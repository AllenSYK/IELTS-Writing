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
import { resolveAiApiKey, AiModelSecretError } from '@/lib/ai-model-secrets'
import { getSupabaseUrl, getSupabaseServiceRoleKey } from '@/lib/supabase/env'

export type AiConfig = {
  provider: string
  apiKey: string
  baseUrl: string
  model: string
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
  }).passthrough())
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
  modelEnv = 'AI_MODEL',
  defaultModel
}: {
  slot: AiModelSlot
  modelEnv?: string
  defaultModel?: string
}): Promise<AiConfig> {
  const stored = await getStoredAiModelSettings()
  if (!stored) return getAiConfig({ modelEnv, defaultModel })

  let apiKey: string
  try {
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
    model: settings[slot]
  }
}

export function getEffectiveGradingAiConfig() {
  return getEffectiveAiConfig({
    slot: 'gradingModel',
    modelEnv: 'QWEN_GRADING_MODEL',
    defaultModel: 'qwen3.5-plus'
  })
}

export function getEffectivePromptAiConfig() {
  return getEffectiveAiConfig({
    slot: 'promptModel',
    modelEnv: 'AI_MODEL',
    defaultModel: 'qwen-plus'
  })
}

export function getEffectiveStudyPlanAiConfig() {
  return getEffectiveAiConfig({
    slot: 'studyPlanModel',
    modelEnv: 'QWEN_STUDY_PLAN_MODEL',
    defaultModel: 'qwen3.5-plus'
  })
}

export function getEffectiveVisionAiConfig() {
  return getEffectiveAiConfig({
    slot: 'visionModel',
    modelEnv: 'QWEN_VISION_MODEL',
    defaultModel: REQUIRED_QWEN_VISION_MODEL
  })
}

export function getEffectiveVisionFallbackAiConfig() {
  return getEffectiveAiConfig({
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

export async function fetchAiCompletion(
  config: AiConfig,
  messages: AiMessage[],
  options: CompletionOptions
): Promise<string> {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), options.timeoutMs ?? configuredTimeoutMs())

  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json'
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: config.model,
        messages,
        ...(config.provider.toLowerCase() === 'qwen' ? { enable_thinking: false } : {}),
        temperature: 0.2,
        max_tokens: options.maxTokens,
        stream: true,
        ...(options.responseFormat ? { response_format: options.responseFormat } : {})
      })
    })

    if (!response.ok) {
      const payload = await response.json().catch(() => null) as unknown
      throw providerHttpError(response.status, payload)
    }
    if (!response.body) {
      throw new AiProviderError('AI 服务未返回流式响应。', undefined, 'ai_no_stream')
    }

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
      const choice = chunk.choices[0]
      if (!choice) return
      if (choice.delta.content) fullContent += choice.delta.content
      if (choice.finish_reason && !finishReason) finishReason = choice.finish_reason
    }

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      lines.forEach(consumeLine)
    }

    buffer += decoder.decode()
    if (buffer.trim()) consumeLine(buffer)

    if (malformedChunkCount > 0) {
      console.warn('[ai-stream-invalid]', {
        requestId: options.requestId,
        malformedChunkCount,
        finishReason: finishReason ?? null
      })
    }
    if (!fullContent.trim()) {
      throw new AiProviderError('AI 服务返回空内容。', undefined, 'ai_empty_response')
    }

    return fullContent.trim()
  } catch (error) {
    if (error instanceof AiProviderError) throw error
    if (error instanceof Error && error.name === 'AbortError') {
      throw new AiProviderError('模型响应超时，请稍后重试或更换模型。', undefined, 'ai_request_timeout')
    }
    if (error instanceof TypeError) {
      throw new AiProviderError('无法连接模型服务，请检查 API Base URL。', undefined, 'ai_network_error')
    }
    throw new AiProviderError('AI 请求失败：请稍后重试。', undefined, 'ai_provider_failed')
  } finally {
    clearTimeout(timeoutId)
  }
}

export async function fetchAiNonStreamingCompletion(
  config: AiConfig,
  messages: AiMessage[],
  options: CompletionOptions
): Promise<string> {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), options.timeoutMs ?? configuredTimeoutMs())

  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json'
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: config.model,
        messages,
        ...(config.provider.toLowerCase() === 'qwen' ? { enable_thinking: false } : {}),
        temperature: 0.2,
        max_tokens: options.maxTokens,
        stream: false,
        ...(options.responseFormat ? { response_format: options.responseFormat } : {})
      })
    })

    const payload = await response.json().catch(() => null) as unknown
    if (!response.ok) {
      throw nonStreamingProviderHttpError(response.status, payload)
    }

    const completion = CompletionResponseSchema.safeParse(payload)
    if (!completion.success) {
      throw new AiResponseError(
        'AI 服务返回的完整响应格式无效。',
        'ai_non_stream_response_invalid',
        completion.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')
      )
    }

    const content = completion.data.choices[0].message.content.trim()
    if (!content) {
      throw new AiProviderError('AI 服务返回空内容。', undefined, 'ai_empty_response')
    }
    return content
  } catch (error) {
    if (error instanceof AiProviderError) throw error
    if (error instanceof Error && error.name === 'AbortError') {
      throw new AiProviderError('模型响应超时，请稍后重试或更换模型。', undefined, 'ai_request_timeout')
    }
    if (error instanceof TypeError) {
      throw new AiProviderError('无法连接模型服务，请检查 API Base URL。', undefined, 'ai_network_error')
    }
    throw new AiProviderError('AI 请求失败：请稍后重试。', undefined, 'ai_provider_failed')
  } finally {
    clearTimeout(timeoutId)
  }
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
  let validationError: AiResponseError | null = null

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const requestMessages = attempt === 0
      ? messages
      : [
          ...messages,
          {
            role: 'user' as const,
            content: [
              'The previous JSON did not pass server validation.',
              validationError?.details ? `Validation errors: ${validationError.details}` : '',
              'Return one corrected JSON object only, without markdown or commentary.'
            ].filter(Boolean).join('\n')
          }
        ]

    try {
      const text = await measureGradingStage({
        requestId,
        model: config.model,
        stage,
        attempt: attempt + 1,
        run: async () => {
          const text = await (responseMode === 'non-stream' ? fetchAiNonStreamingCompletion : fetchAiCompletion)(config, requestMessages, {
            maxTokens,
            requestId,
            stage,
            responseFormat: { type: 'json_object' }
          })
          return validate(parseAiJsonObject(text))
        }
      })
      return text
    } catch (error) {
      if (attempt === 1 || !(error instanceof AiResponseError)) throw error
      validationError = error
    }
  }

  throw new AiResponseError('AI 返回数据验证失败。', 'ai_response_validation_failed')
}
