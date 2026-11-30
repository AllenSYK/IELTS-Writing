import { billingScope } from '@/lib/billing/config'
import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash, randomUUID } from 'node:crypto'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service'
import { getSupabaseServiceRoleKey, getSupabaseUrl } from '@/lib/supabase/env'
import { AiConnectionDefinitionSchema, type AiFeature, type AiConnectionDefinition } from '@/lib/ai-gateway-settings'
import type { QuotaPlanEntry } from '@/lib/ai-quota-plans'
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
  models: Map<AiFeature, ReturnType<typeof fetchManagedAiConfig>>
  eligible?: boolean
  eligibleUntil?: string
  kind?: string
  plan?: () => Promise<QuotaPlanEntry[]>
  quota?: Promise<{ id: string; metered: boolean } | null>
}
const operations = new AsyncLocalStorage<Operation>()

export async function withAiOperation<T>(
  identity: { userId: string; feature?: AiFeature; request?: Request; operationId?: string;
    operations?: boolean; eligible?: boolean; eligibleUntil?: string; kind?: string },
  run: () => T | Promise<T>
): Promise<T> {
  const operationId = identity.operationId ?? randomUUID()
  const key = identity.request?.headers.get('Idempotency-Key')?.trim()
  if (key && !/^[A-Za-z0-9._:-]{1,128}$/.test(key)) {
    throw new GatewayError('请求标识格式无效。', 'ai_idempotency_invalid')
  }
  const operation: Operation = {
    userId: identity.userId, feature: identity.feature, eligible: identity.eligible, kind: identity.kind,
    eligibleUntil: identity.eligibleUntil, operationId, idempotencyKey: key || operationId, signal: identity.request?.signal,
    operations: identity.operations ?? false, steps: new Map(), models: new Map()
  }
  try {
    return await operations.run(operation, run)
  } finally {
    const lease = await operation.quota?.catch(() => null)
    if (lease) {
      try {
        const result = await gatewayService()?.rpc('ai_quota_close', { p_user: identity.userId, p_id: lease.id })
        if (result?.error) console.error('[ai-quota] pending operation close', lease.id)
      } catch {
        console.error('[ai-quota] pending operation close', lease.id)
      }
    }
  }
}

export function setAiQuotaPlan(plan: () => Promise<QuotaPlanEntry[]>) {
  const operation = operations.getStore()
  if (operation && !operation.quota && !operation.plan) operation.plan = plan
}

const quotaErrors: Record<string, readonly [string, string]> = {
  inactive: ['ai_member_inactive', '当前会员权益已失效，请查看会员中心。'],
  duplicate: ['ai_idempotency_conflict', '该请求已提交或正在处理中。'],
  busy: ['ai_operation_busy', '另一个 AI 操作正在处理，请等待该操作完成。'],
  rolling: ['ai_member_rolling_limit', '已达到短期会员额度，请查看侧栏的恢复时间。'],
  period: ['ai_member_period_limit', '当前会员周期剩余额度不足以完成这次操作。'],
  overrun: ['ai_member_reconciliation', '本期有待核对的异常用量，请联系支持。'],
  unbounded: ['ai_operation_unbounded', '此功能暂时无法确认用量上限，请稍后重试。']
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

function strictAiQuota() {
  return process.env.VERCEL_ENV === 'production' || process.env.IELTS_AI_STRICT_QUOTA === 'true'
}

function missingRpc(error: { code?: string }) {
  return error.code === 'PGRST202' || error.code === '42883'
}

export function gatewayUnavailable() {
  return new GatewayError('暂时无法读取模型配置或写入成本账本。', 'ai_settings_unavailable')
}

export function readManagedAiConfig(feature: AiFeature) {
  const active = operations.getStore()
  if (!active) return fetchManagedAiConfig(feature)
  const config = active.models.get(feature) ?? fetchManagedAiConfig(feature)
  active.models.set(feature, config)
  return config
}

async function fetchManagedAiConfig(feature: AiFeature) {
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
  quotaPlan: QuotaPlanEntry[]
}

export function nextAiStep(stage: string) {
  const operation = operations.getStore()
  if (!operation) return stage
  const index = operation.steps.get(stage) ?? 0
  operation.steps.set(stage, index + 1)
  return `${stage}:${index}`
}

async function openQuota(service: NonNullable<ReturnType<typeof gatewayService>>, operation: Operation, call: Call) {
  // Internal question assignment has an authenticated user id but no incoming license result.
  let eligible = operation.eligible
  let eligibleUntil = operation.eligibleUntil
  if (eligible === undefined) {
    const { loadWebLicenseAccessSnapshot, isActiveWebLicenseSnapshot } = await import('@/lib/web-license/access')
    const snapshot = await loadWebLicenseAccessSnapshot(service, operation.userId)
    eligible = isActiveWebLicenseSnapshot(snapshot)
    eligibleUntil = snapshot.activation?.expires_at
  }
  let plan = call.quotaPlan
  if (operation.plan) {
    try {
      plan = await operation.plan()
    } catch {
      plan = []
    }
  }
  const { data, error } = await service.rpc('ai_quota_open', {
    p_user: operation.userId, p_key: operation.idempotencyKey,
    p_kind: operation.kind ?? call.feature, p_plan: plan, p_legacy_active: eligible,
    p_eligible_until: eligibleUntil ?? null, p_scope: billingScope() ?? {}
  })
  if (error || !data) throw gatewayUnavailable()
  if (data.state === 'legacy' && strictAiQuota()) {
    if (typeof data.id === 'string') {
      try {
        const grant = await service.rpc('legacy_unlimited_ai_until', { p_user: operation.userId })
        if (!grant.error && typeof grant.data === 'string') return { id: data.id, metered: false }
      } catch {
        // A failed lookup cannot authorize a model request.
      }
      await service.rpc('ai_quota_close', { p_user: operation.userId, p_id: data.id })
    }
    throw new GatewayError('当前权益的 AI 额度尚未配置，请联系支持。', 'ai_operation_unbounded')
  }
  if (typeof data.id === 'string' && (data.state === 'open' || data.state === 'legacy')) {
    return { id: data.id as string, metered: data.state === 'open' }
  }
  if (data.state === 'legacy') return null
  const failure = quotaErrors[data.state]
  if (!failure) throw gatewayUnavailable()
  throw new GatewayError(failure[1], failure[0])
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
    if (!process.env.NODE_TEST_CONTEXT || call.versionId) throw gatewayUnavailable()
    return run(usage)
  }
  const fingerprint = createHash('sha256').update(JSON.stringify([
    call.endpoint, call.versionId ?? null, call.payload
  ])).digest('hex')
  if (!operation.operations) operation.quota ??= openQuota(service, operation, call)
  const lease = await operation.quota
  const quotaId = lease?.metered ? lease.id : null
  const { data, error } = await service.rpc(quotaId ? 'ai_quota_claim_call' : 'ai_begin_call', {
    ...(quotaId ? { p_quota_operation: quotaId } : {}),
    p_user: operation.userId, p_feature: call.feature, p_operation: operation.operationId,
    p_key: operation.idempotencyKey, p_owner: operation.operations ? 'operations' : 'member',
    p_step: call.stage, p_retry: call.retry, p_fingerprint: fingerprint,
    p_provider: call.provider, p_model: call.model, p_version: call.versionId ?? null,
    p_connection_scope: createHash('sha256').update(call.endpoint).digest('hex'),
    p_input_limit: call.inputReservation, p_output_limit: call.outputLimit
  }).single()
  if (error || !data) {
    if (!strictAiQuota() && !quotaId && !call.versionId && error && missingRpc(error)) return run(usage)
    throw gatewayUnavailable()
  }
  const claim = data as { call_id: string; fresh: boolean; same_input: boolean; needs_extra?: boolean }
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
      p_input_tokens: input, p_output_tokens: output, p_needs_extra: requiresReconciliation || Boolean(claim.needs_extra),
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
