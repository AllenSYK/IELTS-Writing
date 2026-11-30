import { promptQuotaPlan, quotaPlanEntry } from '@/lib/ai-quota-plans'
import { z } from 'zod'
import { measureGradingStage } from '@/lib/grading-performance'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service'
import {
  AI_MODEL_SETTINGS_ID,
  AiModelSettingsSchema,
  normalizeAiBaseUrl,
  type AiModelSettings,
  type AiModelSlot,
  DEFAULT_AI_MODEL_SETTINGS
} from '@/lib/ai-model-settings'
import { resolveAiApiKey, AiModelSecretError, storedAiApiKey } from '@/lib/ai-model-secrets'
import { getSupabaseUrl, getSupabaseServiceRoleKey } from '@/lib/supabase/env'

import { AiEndpointError, postAiEndpoint } from '@/lib/ai-endpoint'
import {
  currentAiFeature, currentAiSignal, GatewayError, nextAiStep, readManagedAiConfig, retainAiUsage,
  safeAiProviderId, trackAiCall, type AiUsage, type ManagedAiConfig
} from '@/lib/ai-gateway'
import type { AiFeature } from '@/lib/ai-gateway-settings'

export type AiConfig = {
  provider: string
  apiKey: string
  baseUrl: string
  model: string
  endpoint?: string
  feature?: AiFeature
  gateway?: ManagedAiConfig
}

export type AiMessage = {
  role: 'system' | 'user'
  content: string | Array<
    | { type: 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string } }
  >
}

type CompletionOptions = {
  maxTokens: number
  requestId: string
  stage?: string
  responseFormat?: { type: 'json_object' }
  timeoutMs?: number
  temperature?: number
  outerAttempt?: { step: string; retry: number }
}

const ProviderDefaults: Record<string, Pick<AiConfig, 'baseUrl' | 'model'>> = {
  qwen: {
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus'
  }
}

const DEFAULT_AI_TIMEOUT_MS = 240_000
export const REQUIRED_QWEN_VISION_MODEL = 'qwen3.5-plus'
export const QWEN_VISION_FALLBACK_MODEL = 'qwen3.5-flash'

const StreamChunkSchema = z.object({
  choices: z.array(z.object({
    delta: z.object({
      content: z.string().nullish()
    }).passthrough(),
    finish_reason: z.string().nullable().optional()
  }).passthrough()).optional()
}).passthrough()

const CompletionResponseSchema = z.object({
  choices: z.array(z.object({
    message: z.object({
      content: z.string()
    }).passthrough(),
    finish_reason: z.string().nullable().optional()
  }).passthrough()).min(1)
}).passthrough()

export class AiConfigurationError extends Error {
  readonly missing: string[]

  constructor(missing: string[]) {
    super(`Missing AI configuration: ${missing.join(', ')}`)
    this.name = 'AiConfigurationError'
    this.missing = missing
  }
}

export class AiProviderError extends Error {
  readonly status?: number
  readonly code: string

  constructor(message: string, status?: number, code = 'ai_provider_failed') {
    super(message)
    this.name = 'AiProviderError'
    this.status = status
    this.code = code
  }
}

export class AiResponseError extends AiProviderError {
  readonly details?: string

  constructor(message: string, code: string, details?: string) {
    super(message, undefined, code)
    this.name = 'AiResponseError'
    this.details = details
  }
}

export function apiStatusForAiError(error: AiProviderError) {
  if (error.code === 'ai_member_inactive') return 403
  if (error.code === 'ai_operation_busy') return 409
  if (error.code === 'ai_member_rolling_limit' || error.code === 'ai_member_period_limit') return 429
  if (error.code === 'ai_operation_unbounded' || error.code === 'ai_member_reconciliation') return 503
  if (error.code === 'ai_idempotency_conflict') return 409
  if (error.code === 'ai_input_limit' || error.code === 'ai_idempotency_invalid') return 400
  if (error.code === 'ai_model_disabled') return 503
  if (error.code === 'ai_rate_limited') return 429
  if (error.code === 'ai_request_timeout') return 504
  if (error.code === 'ai_quota_exhausted') return 503
  if (error.code === 'ai_settings_unavailable' || error.code === 'ai_settings_invalid') return 503
  return 502
}

function env(name: string) {
  return process.env[name]?.trim() || ''
}

function normalizeBaseUrl(baseUrl: string) {
  return normalizeAiBaseUrl(baseUrl)
}

export function getAiModelEnvironmentDefaults(): AiModelSettings {
  return {
    enabled: true,
    provider: env('AI_PROVIDER') || DEFAULT_AI_MODEL_SETTINGS.provider,
    baseUrl: normalizeBaseUrl(env('AI_BASE_URL') || DEFAULT_AI_MODEL_SETTINGS.baseUrl),
    promptModel: env('AI_MODEL') || DEFAULT_AI_MODEL_SETTINGS.promptModel,
    gradingModel: env('QWEN_GRADING_MODEL') || DEFAULT_AI_MODEL_SETTINGS.gradingModel,
    studyPlanModel: env('QWEN_STUDY_PLAN_MODEL') || DEFAULT_AI_MODEL_SETTINGS.studyPlanModel,
    visionModel: env('QWEN_VISION_MODEL') || DEFAULT_AI_MODEL_SETTINGS.visionModel,
    visionFallbackModel: env('QWEN_VISION_FALLBACK_MODEL') || DEFAULT_AI_MODEL_SETTINGS.visionFallbackModel
  }
}

async function getStoredAiModelSettings(): Promise<{ settings: AiModelSettings; value: unknown } | null> {
  if (!getSupabaseUrl() || !getSupabaseServiceRoleKey()) return null
  try {
    const service = createSupabaseServiceRoleClient()
    const { data, error } = await service
      .from('admin_settings')
      .select('setting_value')
      .eq('id', AI_MODEL_SETTINGS_ID)
      .maybeSingle()

    if (error) throw error
    if (!data) return null
    const parsed = AiModelSettingsSchema.safeParse(data?.setting_value)
    if (!parsed.success) throw new AiProviderError('后台模型配置无效，请在管理端重新保存。', 503, 'ai_settings_invalid')
    return parsed.data.enabled ? { settings: parsed.data, value: data.setting_value } : null
  } catch (error) {
    if (error instanceof AiProviderError) throw error
    throw new AiProviderError('暂时无法读取后台模型配置，请稍后重试。', 503, 'ai_settings_unavailable')
  }
}

export function getAiConfig({
  modelEnv = 'AI_MODEL',
  defaultModel
}: {
  modelEnv?: string
  defaultModel?: string
} = {}): AiConfig {
  const provider = env('AI_PROVIDER') || 'qwen'
  const defaults = ProviderDefaults[provider.toLowerCase()]
  const apiKey = env('AI_API_KEY')
  const baseUrl = env('AI_BASE_URL') || defaults?.baseUrl || ''
  const model = env(modelEnv) || defaultModel || defaults?.model || ''
  const missing = [
    !apiKey ? 'AI_API_KEY' : '',
    !baseUrl ? 'AI_BASE_URL' : '',
    !model ? 'AI_MODEL' : ''
  ].filter(Boolean)

  if (missing.length > 0) {
    throw new AiConfigurationError(missing)
  }

  return {
    provider,
    apiKey,
    baseUrl: normalizeBaseUrl(baseUrl),
    model
  }
}

export function getGradingAiConfig() {
  return getAiConfig({
    modelEnv: 'QWEN_GRADING_MODEL',
    defaultModel: 'qwen3.5-plus'
  })
}

export function getVisionAiConfig() {
  const config = getAiConfig({
    modelEnv: 'QWEN_VISION_MODEL',
    defaultModel: REQUIRED_QWEN_VISION_MODEL
  })
  if (config.model !== REQUIRED_QWEN_VISION_MODEL) {
    throw new AiConfigurationError([`QWEN_VISION_MODEL=${REQUIRED_QWEN_VISION_MODEL}`])
  }
  return config
}

export function getVisionFallbackAiConfig() {
  const config = getAiConfig({
    modelEnv: 'QWEN_VISION_FALLBACK_MODEL',
    defaultModel: QWEN_VISION_FALLBACK_MODEL
  })
  if (config.model !== QWEN_VISION_FALLBACK_MODEL) {
    throw new AiConfigurationError([`QWEN_VISION_FALLBACK_MODEL=${QWEN_VISION_FALLBACK_MODEL}`])
  }
  return config
}

export async function getEffectiveAiConfig({
  slot,
  feature: requestedFeature,
  requiredManaged = false,
  modelEnv = 'AI_MODEL',
  defaultModel
}: {
  slot: AiModelSlot
  feature?: AiFeature
  requiredManaged?: boolean
  modelEnv?: string
  defaultModel?: string
}): Promise<AiConfig> {
  const defaultFeatures: Record<AiModelSlot, AiFeature> = {
    gradingModel: 'essay_grading', promptModel: 'task2_prompt', studyPlanModel: 'targeted_practice',
    visionModel: 'writing_image_ocr', visionFallbackModel: 'writing_image_ocr_fallback'
  }
  const feature = requestedFeature ?? currentAiFeature(defaultFeatures[slot])
  try {
    const managed = await readManagedAiConfig(feature)
    if (managed) return managed
  } catch (error) {
    if (error instanceof GatewayError) throw new AiProviderError(error.message, undefined, error.code)
    if (error instanceof AiModelSecretError) throw new AiProviderError(error.message, undefined, 'ai_api_key_unreadable')
    throw error
  }
  if (requiredManaged) throw new AiProviderError('此功能尚未发布可用的模型绑定。', undefined, 'ai_model_disabled')
  const stored = await getStoredAiModelSettings()
  if (!stored) return { ...getAiConfig({ modelEnv, defaultModel }), feature }

  let apiKey: string
  try {
    const usesStoredKey = storedAiApiKey(stored.value)
    if (!usesStoredKey && new URL(stored.settings.baseUrl).origin !== new URL(getAiModelEnvironmentDefaults().baseUrl).origin) {
      throw new AiProviderError('旧配置需要用于该接口的 API 密钥。', undefined, 'ai_api_key_unreadable')
    }
    apiKey = resolveAiApiKey(stored.value)
  } catch (error) {
    if (error instanceof AiModelSecretError) throw new AiProviderError(error.message, undefined, 'ai_api_key_unreadable')
    throw error
  }
  if (!apiKey) throw new AiConfigurationError(['AI_API_KEY'])
  const { settings } = stored

  return {
    provider: settings.provider,
    apiKey,
    baseUrl: normalizeBaseUrl(settings.baseUrl),
    model: settings[slot],
    feature
  }
}

export function getEffectiveGradingAiConfig(feature?: AiFeature) {
  return getEffectiveAiConfig({
    feature,
    slot: 'gradingModel',
    modelEnv: 'QWEN_GRADING_MODEL',
    defaultModel: 'qwen3.5-plus'
  })
}

export function getEffectivePromptAiConfig(feature?: AiFeature) {
  return getEffectiveAiConfig({
    feature,
    slot: 'promptModel',
    modelEnv: 'AI_MODEL',
    defaultModel: 'qwen-plus'
  })
}

export function getEffectiveStudyPlanAiConfig(feature?: AiFeature) {
  return getEffectiveAiConfig({
    feature,
    slot: 'studyPlanModel',
    modelEnv: 'QWEN_STUDY_PLAN_MODEL',
    defaultModel: 'qwen3.5-plus'
  })
}

export function getEffectiveVisionAiConfig(feature?: AiFeature) {
  return getEffectiveAiConfig({
    feature,
    slot: 'visionModel',
    modelEnv: 'QWEN_VISION_MODEL',
    defaultModel: REQUIRED_QWEN_VISION_MODEL
  })
}

export function getEffectiveVisionFallbackAiConfig(feature?: AiFeature) {
  return getEffectiveAiConfig({
    feature,
    slot: 'visionFallbackModel',
    modelEnv: 'QWEN_VISION_FALLBACK_MODEL',
    defaultModel: QWEN_VISION_FALLBACK_MODEL
  })
}

export function createAiRequestId(prefix: 'eval' | 'gen' | 'parse') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function configuredTimeoutMs() {
  const timeoutMs = Number(process.env.AI_TIMEOUT_MS || DEFAULT_AI_TIMEOUT_MS)
  return Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_AI_TIMEOUT_MS
}

function providerHttpError(status: number, body?: unknown) {
  const detail = providerErrorText(body)
  if (
    status >= 400 && status < 500 &&
    /(AllocationQuota\.FreeTierOnly|free quota exhausted|quota exhausted|insufficient[_\s-]*(quota|balance|credit)|billing|余额不足|额度.*耗尽)/i.test(detail)
  ) {
    return new AiProviderError(
      '模型服务额度已耗尽，请充值或更换有额度的 API Key。',
      status,
      'ai_quota_exhausted'
    )
  }
  if (
    status === 401 ||
    (status === 403 && /(invalid|incorrect|unauthorized|authentication).*(api[ _-]?key|token)|(api[ _-]?key|token).*(invalid|incorrect|unauthorized|expired)/i.test(detail))
  ) {
    return new AiProviderError('API 密钥无效，请在管理端检查或更换密钥。', status, 'ai_api_key_invalid')
  }
  if (
    status === 403 || status === 404 ||
    (status >= 400 && status < 500 && /(model|deployment|endpoint).*(not found|does not exist|invalid|permission|access|不存在|无权)|无权.*(模型|访问)/i.test(detail))
  ) {
    return new AiProviderError('模型不存在，或当前 API Key 没有访问权限；请同时检查 API Base URL。', status, 'ai_model_or_endpoint_invalid')
  }
  if (status === 429) {
    return new AiProviderError('请求过于频繁，请稍后重试。', status, 'ai_rate_limited')
  }
  if (status >= 500) {
    return new AiProviderError(`AI 服务暂时不可用 (HTTP ${status})，请稍后重试。`, status, 'ai_server_error')
  }
  return new AiProviderError(`AI 服务返回 HTTP ${status} 错误。`, status, 'ai_http_error')
}

function providerErrorText(value: unknown) {
  const parsed = z.object({
    error: z.object({
      code: z.union([z.string(), z.number()]).optional(),
      message: z.string().optional()
    }).optional(),
    code: z.union([z.string(), z.number()]).optional(),
    message: z.string().optional()
  }).passthrough().safeParse(value)
  if (!parsed.success) return ''
  return [
    parsed.data.error?.code,
    parsed.data.error?.message,
    parsed.data.code,
    parsed.data.message
  ].filter(Boolean).join(' ')
}

function nonStreamingProviderHttpError(status: number, body: unknown) {
  const detail = providerErrorText(body)
  if (
    status >= 400 &&
    status < 500 &&
    /(image|image_url|vision|visual|multimodal|multi-modal|图片|图像|视觉|多模态)/i.test(detail) &&
    /(unsupported|not support|does not support|invalid modality|only text|不支持|仅支持文本)/i.test(detail)
  ) {
    return new AiProviderError(
      '当前配置的图片识别模型暂时无法处理图片。',
      status,
      'vision_model_image_input_unsupported'
    )
  }
  return providerHttpError(status, body)
}

function readStreamChunk(data: string) {
  let parsed: unknown
  try {
    parsed = JSON.parse(data)
  } catch {
    return null
  }
  const chunk = StreamChunkSchema.safeParse(parsed)
  return chunk.success ? chunk.data : null
}

function rememberUsage(payload: unknown, usage: AiUsage, apiKey: string) {
  if (!payload || typeof payload !== 'object') return
  if ('id' in payload) usage.providerId = safeAiProviderId(payload.id, apiKey) ?? usage.providerId
  if ('usage' in payload) usage.raw = retainAiUsage(payload.usage, apiKey) ?? usage.raw
}

async function readAiStream(response: Response, usage: AiUsage, apiKey: string, requestId: string) {
  if (!response.body) throw new AiProviderError('AI 服务未返回流式响应。', undefined, 'ai_no_stream')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let fullContent = ''
  let buffer = ''
  let malformedChunkCount = 0
  let finishReason: string | undefined
  const consumeLine = (line: string) => {
    const trimmed = line.trim()
    if (!trimmed.startsWith('data:')) return
    const data = trimmed.slice(5).trimStart()
    if (!data || data === '[DONE]') return
    const chunk = readStreamChunk(data)
    if (!chunk) {
      malformedChunkCount += 1
      return
    }
    rememberUsage(chunk, usage, apiKey)
    const choice = chunk.choices?.[0]
    if (!choice) return
    if (choice.delta?.content) fullContent += choice.delta.content
    if (choice.finish_reason && !finishReason) finishReason = choice.finish_reason
  }
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    if (fullContent.length + buffer.length > 4_000_000) {
      await reader.cancel()
      throw new AiResponseError('AI 服务返回内容超过安全上限。', 'ai_response_too_large')
    }
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''
    lines.forEach(consumeLine)
  }
  buffer += decoder.decode()
  if (buffer.trim()) consumeLine(buffer)
  if (malformedChunkCount > 0) console.warn('[ai-stream-invalid]', { requestId, malformedChunkCount, finishReason })
  return fullContent.trim()
}

function inputReservation(messages: AiMessage[]) {
  const measureText = (text: string) => Buffer.byteLength(text, 'utf8')
  return messages.reduce((total, message) => total + 32 + (
    typeof message.content === 'string' ? measureText(message.content) :
      message.content.reduce((sum, part) => sum + (part.type === 'text' ? measureText(part.text) : 16_384), 0)
  ), 0)
}

export async function executeAI<T = string>(
  config: AiConfig,
  messages: AiMessage[],
  options: CompletionOptions & { stream: boolean; validate?: (value: unknown) => T }
): Promise<T> {
  if (process.env.IELTS_AI_PROVIDER_DISABLED === 'true') {
    throw new AiProviderError('AI 模型调用已停用。', 503, 'ai_model_disabled')
  }
  const { validate, stream, requestId } = options
  const settings = config.gateway?.settings
  const maxTokens = settings ? Math.min(options.maxTokens, settings.maxOutputTokens) : options.maxTokens
  const maxRetries = options.outerAttempt ? 0 : settings?.maxRetries ?? (validate ? 1 : 0)
  const endpoint = config.endpoint ?? `${config.baseUrl}/chat/completions`
  const feature = config.feature ?? currentAiFeature('essay_grading')
  const stage = options.stage ?? 'completion'
  const step = options.outerAttempt?.step ?? nextAiStep(stage)
  const planModel = { feature, gateway: config.gateway }
  const planEntry = feature === 'task1_prompt' || feature === 'task2_prompt'
    ? promptQuotaPlan(planModel)
    : quotaPlanEntry(planModel, 1, maxTokens)
  const deadline = AbortSignal.timeout(Math.min(options.timeoutMs ?? configuredTimeoutMs(), 240_000))
  const thinking = settings?.thinking ?? (config.provider.toLowerCase() === 'qwen' ? 'disabled' : 'provider_default')
  const callerSignal = currentAiSignal()
  let requestMessages = messages
  for (let retry = 0; ; retry += 1) {
    const reservedInput = inputReservation(requestMessages)
    if (settings && reservedInput > settings.maxInputTokens) {
      throw new AiProviderError('输入超过此模型的上限。', undefined, 'ai_input_limit')
    }

    const payload = JSON.stringify({
      model: config.model,
      messages: requestMessages,
      ...(thinking !== 'provider_default' ? { enable_thinking: thinking === 'enabled' } : {}),
      temperature: options.temperature ?? 0.2,
      [settings?.outputParameter ?? 'max_tokens']: maxTokens,
      stream,
      ...(stream && (settings?.streamUsage ?? ['qwen', 'openai'].includes(config.provider.toLowerCase()))
        ? { stream_options: { include_usage: true } } : {}),
      ...(options.responseFormat && (settings?.jsonMode ?? true) ? { response_format: options.responseFormat } : {})
    })

    // A replay still passes the same business validator without dispatching a provider call.
    let validated: { result: T } | undefined
    try {
      const text = await measureGradingStage({
        requestId, model: config.model, stage, attempt: (options.outerAttempt?.retry ?? retry) + 1,
        run: () => trackAiCall({
          feature, provider: config.provider, model: config.model, endpoint,
          versionId: config.gateway?.versionId, payload, stage: step, retry: options.outerAttempt?.retry ?? retry,
          inputReservation: reservedInput, outputLimit: maxTokens, quotaPlan: planEntry ? [planEntry] : []
        }, async (usage) => {
          const timeout = AbortSignal.timeout(Math.min(settings?.timeoutMs ?? configuredTimeoutMs(), options.timeoutMs ?? 240_000))
          const signal = AbortSignal.any(callerSignal ? [timeout, deadline, callerSignal] : [timeout, deadline])
          try {
            const response = await postAiEndpoint(endpoint, payload, config.apiKey, usage.clientRequestId, signal, () => { usage.dispatched = true })
            usage.providerId = safeAiProviderId(
              response.headers.get('x-request-id') ?? response.headers.get('request-id') ?? response.headers.get('x-dashscope-request-id'),
              config.apiKey
            )
            let content: string
            if (stream && response.ok) {
              content = await readAiStream(response, usage, config.apiKey, requestId)
            } else {
              const body = await response.json().catch(() => null) as unknown
              signal.throwIfAborted()
              rememberUsage(body, usage, config.apiKey)
              if (!response.ok) throw (stream ? providerHttpError : nonStreamingProviderHttpError)(response.status, body)
              const completion = CompletionResponseSchema.safeParse(body)
              if (!completion.success) throw new AiResponseError('AI 服务返回的完整响应格式无效。', 'ai_non_stream_response_invalid')
              content = completion.data.choices[0].message.content.trim()
            }
            if (config.apiKey && content.includes(config.apiKey)) {
              throw new AiProviderError('供应商输出包含受保护内容。', undefined, 'ai_sensitive_output')
            }
            if (!content) throw new AiProviderError('AI 服务返回空内容。', undefined, 'ai_empty_response')
            if (validate) validated = { result: validate(parseAiJsonObject(content)) }
            return content
          } catch (error) {
            if (callerSignal?.aborted) {
              usage.status = 'cancelled'
              throw new AiProviderError('模型请求已取消。', undefined, 'ai_request_cancelled')
            }
            if (timeout.aborted || deadline.aborted) throw new AiProviderError('模型响应超时，请稍后重试或更换模型。', undefined, 'ai_request_timeout')
            if (error instanceof AiProviderError) throw error
            if (error instanceof AiEndpointError) throw new AiProviderError(error.message, undefined, 'ai_endpoint_forbidden')
            throw new AiProviderError('无法连接模型服务，请检查 API Base URL。', undefined, 'ai_network_error')
          }
        })
      })
      if (validated) return validated.result
      return validate ? validate(parseAiJsonObject(text)) : text as T
    } catch (error) {
      if (error instanceof GatewayError) throw new AiProviderError(error.message, undefined, error.code)
      const invalidResponse = error instanceof AiResponseError
      const transient = settings && error instanceof AiProviderError &&
        ['ai_server_error', 'ai_rate_limited', 'ai_network_error', 'ai_request_timeout', 'ai_empty_response'].includes(error.code)
      if (retry >= maxRetries || (!invalidResponse && !transient) || callerSignal?.aborted || deadline.aborted) throw error
      if (invalidResponse && validate) requestMessages = [...messages, {
        role: 'user',
        content: [
          'The previous JSON did not pass server validation.',
          error.details ? `Validation errors: ${error.details}` : '',
          'Return one corrected JSON object only, without markdown or commentary.'
        ].filter(Boolean).join('\n')
      }]
      if (transient) await new Promise<void>((resolve) => setTimeout(resolve, 200 * 2 ** retry))
    }
  }
}

export function fetchAiCompletion(config: AiConfig, messages: AiMessage[], options: CompletionOptions) {
  return executeAI(config, messages, { ...options, stream: true })
}

export function fetchAiNonStreamingCompletion(config: AiConfig, messages: AiMessage[], options: CompletionOptions) {
  return executeAI(config, messages, { ...options, stream: false })
}

function stripMarkdownCodeFence(text: string) {
  const trimmed = text.trim().replace(/^\uFEFF/, '')
  const fenced = trimmed.match(/^```(?:json|JSON)?\s*([\s\S]*?)\s*```$/)
  return (fenced ? fenced[1] : trimmed).trim()
}

function extractJsonObject(text: string) {
  const firstBrace = text.indexOf('{')
  const lastBrace = text.lastIndexOf('}')
  return firstBrace >= 0 && lastBrace > firstBrace
    ? text.slice(firstBrace, lastBrace + 1)
    : null
}

function parseCandidate(candidate: string) {
  try {
    return JSON.parse(candidate) as unknown
  } catch {
    return JSON.parse(candidate.replace(/"(?:[^"\\]|\\[\s\S])*"|,\s*(?=[}\]])/g, (match) => match.startsWith('"') ? match : '')) as unknown
  }
}

export function parseAiJsonObject(text: string) {
  const cleaned = stripMarkdownCodeFence(text)
  try {
    return parseCandidate(cleaned)
  } catch {
    const extracted = extractJsonObject(cleaned)
    if (extracted && extracted !== cleaned) {
      try {
        return parseCandidate(extracted)
      } catch {
        // The caller retries validated model output once; speculative repair would hide invalid data.
      }
    }
  }

  throw new AiResponseError(
    '批改结果格式异常，内容已保留。你可以重新请求。',
    'ai_json_parse_error'
  )
}

export async function requestValidatedJson<T>({
  config,
  messages,
  maxTokens,
  requestId,
  stage = 'completion',
  responseMode = 'stream',
  validate
}: {
  config: AiConfig
  messages: AiMessage[]
  maxTokens: number
  requestId: string
  stage?: string
  responseMode?: 'stream' | 'non-stream'
  validate: (value: unknown) => T
}) {
  return executeAI(config, messages, {
    maxTokens, requestId, stage, stream: responseMode === 'stream',
    responseFormat: { type: 'json_object' }, validate
  })
}
