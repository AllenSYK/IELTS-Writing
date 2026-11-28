import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash, randomUUID } from 'node:crypto'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service'
import { getSupabaseServiceRoleKey, getSupabaseUrl } from '@/lib/supabase/env'
import { AiConnectionDefinitionSchema, type AiFeature, type AiConnectionDefinition } from '@/lib/ai-gateway-settings'
import { decryptAiApiKey } from '@/lib/ai-model-secrets'

export type ManagedAiConfig = { versionId: string; settings: AiConnectionDefinition }
export type AiUsage = {
  providerId: string | null
  clientRequestId: string
  raw: Record<string, unknown> | null
  dispatched: boolean
  status: 'succeeded' | 'failed' | 'cancelled'
}
export class GatewayError extends Error {
  readonly code: string

  constructor(message: string, code: string) {
    super(message)
    this.code = code
    this.name = 'GatewayError'
  }
}

type Operation = {
  userId: string
  feature?: AiFeature
  operationId: string
  idempotencyKey: string
  operations: boolean
  signal?: AbortSignal
  steps: Map<string, number>
}
const operations = new AsyncLocalStorage<Operation>()

export function withAiOperation<T>(
  identity: { userId: string; feature?: AiFeature; request?: Request; operationId?: string; operations?: boolean },
  run: () => T
): T {
  const operationId = identity.operationId ?? randomUUID()
  const key = identity.request?.headers.get('Idempotency-Key')?.trim()
  if (key && !/^[A-Za-z0-9._:-]{1,128}$/.test(key)) {
    throw new GatewayError('请求标识格式无效。', 'ai_idempotency_invalid')
  }
  return operations.run({
    userId: identity.userId, feature: identity.feature,
    operationId, idempotencyKey: key || operationId, signal: identity.request?.signal,
    operations: identity.operations ?? false, steps: new Map()
  }, run)
}

export function currentAiFeature(fallback: AiFeature) {
  return operations.getStore()?.feature ?? fallback
}
export function currentAiSignal() {
  return operations.getStore()?.signal
}

function gatewayService() {
  return getSupabaseUrl() && getSupabaseServiceRoleKey() ? createSupabaseServiceRoleClient() : null
}

function missingRpc(error: { code?: string }) {
  return error.code === 'PGRST202' || error.code === '42883'
}

export function gatewayUnavailable() {
  return new GatewayError('暂时无法读取模型配置或写入成本账本。', 'ai_settings_unavailable')
}

export async function readManagedAiConfig(feature: AiFeature) {
  const service = gatewayService()
  if (!service) return null
  const { data, error } = await service.rpc('ai_resolve_model', { p_feature: feature }).maybeSingle()
  if (error) {
    if (missingRpc(error)) return null
    throw gatewayUnavailable()
  }
  if (!data) return null
  const row = data as { id: string; definition: unknown; encrypted_api_key: string }
  const parsed = AiConnectionDefinitionSchema.safeParse(row.definition)
  if (!parsed.success) throw new GatewayError('模型配置格式无效。', 'ai_settings_invalid')
  const settings = parsed.data
  if (!settings.enabled) throw new GatewayError('此功能绑定的模型已停用。', 'ai_model_disabled')
  return {
    provider: settings.provider, model: settings.model, baseUrl: settings.endpoint, endpoint: settings.endpoint,
    apiKey: decryptAiApiKey(row.encrypted_api_key), gateway: { versionId: row.id, settings }, feature
  }
}

function tokenCount(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 100_000_000 ? value : null
}

export function usageDetails(raw: Record<string, unknown> | null) {
  const input = tokenCount(raw?.prompt_tokens ?? raw?.input_tokens)
  const output = tokenCount(raw?.completion_tokens ?? raw?.output_tokens)
  const total = tokenCount(raw?.total_tokens)
  // Reasoning/image/cache detail counters inside input or output are already counted there.
  const requiresReconciliation = (typeof raw?.additional_cny === 'string' || typeof raw?.additional_cny === 'number') ||
    Boolean(raw?.additional_fees || raw?.billable_image_units || raw?.billable_reasoning_units) ||
    (input !== null && output !== null && total !== null && total !== input + output)
  return { input, output, requiresReconciliation }
}

export function safeAiProviderId(value: unknown, apiKey: string) {
  return typeof value === 'string' && /^[\w.:-]{1,256}$/.test(value) && !value.includes(apiKey) ? value : null
}

export function retainAiUsage(value: unknown, apiKey: string): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const encoded = JSON.stringify(value)
  if (encoded.length > 16_384) return null
  return JSON.parse(JSON.stringify(value, (key, entry: unknown) => {
    if (/secret|password|authorization|api.?key|credential/i.test(key) || (apiKey && key.includes(apiKey))) return undefined
    if (typeof entry === 'string' && apiKey && entry.includes(apiKey)) return undefined
    return entry
  })) as Record<string, unknown>
}

type Replay = { text: string } | { error: unknown }
const replay = new Map<string, { result: Replay; expires: number }>()
function saveReplay(id: string, result: Replay) {
  const now = Date.now()
  for (const [key, item] of replay) if (item.expires <= now) replay.delete(key)
  if (replay.size >= 64) {
    const oldest = replay.keys().next()
    if (!oldest.done) replay.delete(oldest.value)
  }
  const entry = { result, expires: now + 5 * 60_000 }
  replay.set(id, entry)
  setTimeout(() => {
    if (replay.get(id) === entry) replay.delete(id)
  }, entry.expires - now).unref()
}

type Call = {
  feature: AiFeature
  provider: string
  model: string
  endpoint: string
  versionId?: string
  payload: string
  stage: string
  retry: number
  inputReservation: number
  outputLimit: number
}

export function nextAiStep(stage: string) {
  const operation = operations.getStore()
  if (!operation) return stage
  const index = operation.steps.get(stage) ?? 0
  operation.steps.set(stage, index + 1)
  return `${stage}:${index}`
}

export async function trackAiCall(call: Call, run: (usage: AiUsage) => Promise<string>): Promise<string> {
  const operation = operations.getStore()
  const service = gatewayService()
  const usage: AiUsage = { clientRequestId: randomUUID(), providerId: null, raw: null, dispatched: false, status: 'failed' }
  if (!operation) {
    // Direct use by isolated unit tests has no authenticated business operation.
    if (!process.env.NODE_TEST_CONTEXT || process.env.NODE_ENV === 'production') throw new GatewayError('AI 请求缺少已验证的业务身份。', 'ai_operation_missing')
    return run(usage)
  }
  if (!service) {
    if (call.versionId) throw gatewayUnavailable()
    return run(usage)
  }
  const fingerprint = createHash('sha256').update(JSON.stringify([
    call.endpoint, call.versionId ?? null, call.payload
  ])).digest('hex')
  const { data, error } = await service.rpc('ai_begin_call', {
    p_user: operation.userId, p_feature: call.feature, p_operation: operation.operationId,
    p_key: operation.idempotencyKey, p_owner: operation.operations ? 'operations' : 'member',
    p_step: call.stage, p_retry: call.retry, p_fingerprint: fingerprint,
    p_provider: call.provider, p_model: call.model, p_version: call.versionId ?? null,
    p_connection_scope: createHash('sha256').update(call.endpoint).digest('hex'),
    p_input_limit: call.inputReservation, p_output_limit: call.outputLimit
  }).single()
  if (error || !data) {
    if (!call.versionId && error && missingRpc(error)) return run(usage)
    throw gatewayUnavailable()
  }
  const claim = data as { call_id: string; fresh: boolean; same_input: boolean }
  if (!claim.same_input) throw new GatewayError('此请求标识已用于不同模型输入。', 'ai_idempotency_conflict')
  if (!claim.fresh) {
    const cached = replay.get(claim.call_id)
    if (cached && cached.expires > Date.now()) {
      if ('text' in cached.result) return cached.result.text
      throw cached.result.error
    }
    throw new GatewayError('此请求已经处理或仍在处理中。', 'ai_idempotency_conflict')
  }

  usage.clientRequestId = claim.call_id
  let result: string
  try {
    result = await run(usage)
    usage.status = 'succeeded'
  } catch (error) {
    if (!operation.operations) saveReplay(claim.call_id, { error })
    throw error
  } finally {
    const { input, output, requiresReconciliation } = usageDetails(usage.raw)
    const params = {
      p_call: claim.call_id, p_status: usage.status, p_provider_id: usage.providerId, p_usage: usage.raw,
      p_input_tokens: input, p_output_tokens: output, p_needs_extra: requiresReconciliation,
      p_dispatched: usage.dispatched
    }
    let finalized = false
    for (let attempt = 0; attempt < 2 && !finalized; attempt++) {
      try {
        const settlement = await service.rpc('ai_finish_call', params)
        finalized = !settlement.error
      } catch {
        // The pre-dispatch reservation remains available for reconciliation.
      }
    }
    if (!finalized) console.error('[ai-ledger] pending call settlement', claim.call_id)
  }
  if (!operation.operations) saveReplay(claim.call_id, { text: result })
  return result
}
