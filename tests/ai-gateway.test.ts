import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import test, { type TestContext } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import { checkAiEndpoint, isPublicAiAddress, resolveAiEndpoint, postAiEndpoint } from '@/lib/ai-endpoint'
import { withAiOperation, usageDetails } from '@/lib/ai-gateway'
import { encryptAiApiKey } from '@/lib/ai-model-secrets'
import { executeAI, getEffectiveAiConfig, AiResponseError, type AiConfig } from '@/lib/ai-provider'
import { createAdminAiGatewayHandlers } from '@/lib/admin/ai-gateway-handler'
import { assertTrustedAdminMutationRequest } from '@/lib/admin/trusted-origin'

const modelVersion = 'fd28cbf4-9188-41b4-ab7d-baea4839bae0'
const userId = 'f6bea1d3-07b9-4c23-9dc6-0cbb7531fa0a'
const secondUser = '74cc8490-fc89-4efc-889f-505836ffeee6'
const API_KEY = 'fixture-api-key-do-not-return'
const definition = {
  displayName: 'Fixture model', provider: 'fixture', endpoint: '', model: 'fixture-1', enabled: true,
  maxOutputTokens: 128, maxInputTokens: 32_000, timeoutMs: 1_000, maxRetries: 1,
  streamUsage: true, jsonMode: true, outputParameter: 'max_completion_tokens' as const, thinking: 'disabled' as const
}

type DbParams = Record<string, unknown>

async function fixture(t: TestContext) {
  const oldEnv = { ...process.env }
  process.env.AI_SETTINGS_ENCRYPTION_KEY = 'independent-fixture-encryption-key'
  const encrypted = encryptAiApiKey(API_KEY, true)
  const claims = new Map<string, { call_id: string; fingerprint: unknown }>()
  const starts: DbParams[] = []
  const finishes: DbParams[] = []
  const drafts: DbParams[] = []
  const calls: Array<{ body: DbParams; authorization?: string; id?: string | string[] }> = []
  const resolutions: DbParams[] = []
  const opens: DbParams[] = []
  const closes: DbParams[] = []
  let quotaStatus = 'legacy'
  let authorized = true
  let ledgerAvailable = true
  let legacyUnlimited = false
  let responseMode: 'stream' | 'missing' | 'retry' | 'echo' | 'invalid' | 'cancel' = 'stream'
  const server = createServer(async (request, response) => {
    let input = ''
    for await (const chunk of request) input += chunk
    const body = input ? JSON.parse(input) as DbParams : {}
    const path = request.url
    const send = (value: unknown, status = 200) => {
      response.writeHead(status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(value))
    }

    switch (path) {
      case '/rest/v1/rpc/ai_resolve_model':
        resolutions.push(body)
        return send([{ id: modelVersion, definition: { ...definition, endpoint: `${origin}/provider` }, encrypted_api_key: encrypted }])
      case '/rest/v1/rpc/ai_quota_open':
        opens.push(body)
        return send({ state: quotaStatus, ...(quotaStatus === 'open' ? { id: 'metered-operation-1' }
          : quotaStatus === 'legacy' && process.env.IELTS_AI_STRICT_QUOTA === 'true' ? { id: 'legacy-operation-1' } : {}) })
      case '/rest/v1/rpc/ai_quota_close':
        closes.push(body)
        return send(null)
      case '/rest/v1/rpc/legacy_unlimited_ai_until':
        return send(legacyUnlimited && body.p_user === userId ? '2028-01-01T00:00:00+00:00' : null)
      case '/rest/v1/rpc/ai_quota_claim_call':
      case '/rest/v1/rpc/ai_begin_call': {
        if (!ledgerAvailable) return send({ code: 'PGRST202' }, 404)
        const key = JSON.stringify([body.p_user, body.p_feature, body.p_key, body.p_step, body.p_retry])
        let claim = claims.get(key)
        const fresh = !claim
        if (!claim) {
          claim = { call_id: randomUUID(), fingerprint: body.p_fingerprint }
          starts.push(body)
          claims.set(key, claim)
        }
        return send({ call_id: claim.call_id, fresh, same_input: claim.fingerprint === body.p_fingerprint })
      }
      case '/rest/v1/rpc/ai_finish_call':
        finishes.push(body)
        return send(null)
      case '/rest/v1/rpc/ai_change_model':
        drafts.push(body)
        return send(modelVersion)
      case '/rest/v1/rpc/ai_admin_snapshot':
        return send({ models: [{ versionId: modelVersion, keyConfigured: true }], bindings: [], calls: [] })
      case '/redirect':
        response.writeHead(307, { location: `${origin}/provider` }).end()
        return
      case '/provider': {
        calls.push({ body, authorization: request.headers.authorization, id: request.headers['x-client-request-id'] })
        response.setHeader('x-request-id', `request-${calls.length}`)
        if (responseMode === 'cancel') {
          response.writeHead(200, { 'content-type': 'text/event-stream' })
          response.write('data: ')
          return
        }
        if (responseMode === 'retry' && calls.length === 1) {
          return send({ error: { message: 'provider failure' }, usage: { input_tokens: 3, output_tokens: 1 } }, 502)
        }
        if (responseMode === 'missing') {
          response.writeHead(200, { 'content-type': 'text/event-stream' })
          return response.end('data: {"id":"response-missing","choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n')
        }
        if (responseMode === 'echo') return send({ choices: [{ message: { content: API_KEY } }] })
        if (responseMode === 'invalid') {
          const content = calls.length === 1 ? '{"value":"bad"}' : '{"value":"valid"}'
          return send({ choices: [{ message: { content } }], usage: { prompt_tokens: 3, completion_tokens: 2 } })
        }
        response.writeHead(200, { 'content-type': 'text/event-stream' })
        response.write('data: {"id":"wire-')
        response.write(`${calls.length}","choices":[{"delta":{"content":"ok"}}]}\r\n\r\ndata: {"choices":[],"usage":{"prompt_tokens":7,"completion_tokens":5,`)
        return response.end(`"total_tokens":12,"prompt_tokens_details":{"cached_tokens":4},"completion_tokens_details":{"reasoning_tokens":2},"echo":"${API_KEY}"}}\n\ndata: [DONE]\n\n`)
      }
      default:
        return send({ code: 'PGRST202' }, 404)
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const origin = `http://127.0.0.1:${address.port}`
  process.env.NEXT_PUBLIC_SUPABASE_URL = origin
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture-service-role'
  const service = createClient(origin, 'fixture-service-role')
  const admin = createAdminAiGatewayHandlers({
    authorize: async (request) => {
      assertTrustedAdminMutationRequest(request)
      if (!authorized) throw new Response('', { status: 403 })
      return { user: { id: userId }, service }
    },
    errorResponse: (error) => Response.json({}, { status: error instanceof Response ? error.status : 500 })
  })
  t.after(async () => {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    for (const key of Object.keys(process.env)) if (!(key in oldEnv)) delete process.env[key]
    Object.assign(process.env, oldEnv)
  })
  return {
    admin, calls, drafts, starts, finishes, resolutions, opens, closes, origin, encrypted,
    setQuota: (status: string) => { quotaStatus = status },
    allowLegacyUnlimited: () => { legacyUnlimited = true },
    setMode: (mode: typeof responseMode) => { responseMode = mode },
    deny: () => { authorized = false },
    disableLedger: () => { ledgerAvailable = false },
    config: {
      provider: definition.provider, model: definition.model, apiKey: API_KEY,
      baseUrl: origin, endpoint: `${origin}/provider`, feature: 'essay_grading',
      gateway: { versionId: modelVersion, settings: { ...definition, endpoint: `${origin}/provider` } }
    } satisfies AiConfig
  }
}

const input = [{ role: 'user' as const, content: 'Classroom evidence' }]
const settings = { requestId: 'local-operation', maxTokens: 1000, stream: true, stage: 'score' }
function memberRun<T>(origin: string, key: string, run: () => Promise<T>, actor = userId) {
  return withAiOperation({
    userId: actor, eligible: true, request: new Request(origin, { headers: { 'Idempotency-Key': key } })
  }, run)
}

test('the authorized endpoint pins only public addresses and stops redirects before a second request', async (t) => {
  const f = await fixture(t)
  for (const address of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '100.64.0.1', '::1', '::ffff:127.0.0.1', 'fe80::10', 'fc00::1']) {
    assert.equal(isPublicAiAddress(address), false)
  }
  for (const address of ['1.1.1.1', '2606:4700::1111']) assert.equal(isPublicAiAddress(address), true)
  for (const url of ['https://127.0.0.1', 'https://metadata.google.internal', 'http://api.openai.com', 'https://user:secret@api.openai.com/', 'https://api.openai.com.fakedomain.example']) {
    assert.throws(() => checkAiEndpoint(url), { name: 'AiEndpointError' })
  }
  const resolver = (addresses: Array<{ address: string; family: number }>) => (async () => addresses) as unknown as Parameters<typeof resolveAiEndpoint>[1]
  await assert.rejects(resolveAiEndpoint('https://api.openai.com/v1', resolver([
    { address: '1.1.1.1', family: 4 }, { address: '169.254.169.254', family: 4 }
  ])), { name: 'AiEndpointError' })
  const verified = await resolveAiEndpoint('https://api.openai.com/v1', resolver([{ address: '1.1.1.1', family: 4 }]))
  assert.equal(verified.address, '1.1.1.1')
  const response = await postAiEndpoint(`${f.origin}/redirect`, '{}', API_KEY, 'ssrf-fixture', AbortSignal.timeout(1000), () => {})
  assert.equal(response.status, 307)
  assert.equal(f.calls.length, 0)
})

test('feature resolution and stream-only usage flow through a scoped exact-once claim', async (t) => {
  const f = await fixture(t)
  const config = await getEffectiveAiConfig({ slot: 'promptModel', feature: 'task1_prompt' })
  assert.equal(f.resolutions[0].p_feature, 'task1_prompt')
  const run = (key: string, actor = userId) => memberRun(f.origin, key, () => executeAI(config, input, settings), actor)
  assert.deepEqual(await Promise.allSettled([run('A'), run('A')]).then((results) => results.map((r) => r.status).sort()),
    ['fulfilled', 'rejected'])
  assert.equal(await run('A'), 'ok')
  assert.equal(f.calls.length, 1)
  assert.equal(f.starts[0].p_feature, 'task1_prompt')
  assert.equal(f.starts[0].p_version, modelVersion)
  assert.equal(f.calls[0].body.max_completion_tokens, 128)
  assert.deepEqual(f.calls[0].body.stream_options, { include_usage: true })
  assert.equal(f.calls[0].authorization, `Bearer ${API_KEY}`)
  assert.equal(f.calls[0].id, f.finishes[0].p_call)
  assert.equal(f.finishes[0].p_provider_id, 'wire-1')
  assert.equal(f.finishes[0].p_input_tokens, 7)
  assert.equal(f.finishes[0].p_output_tokens, 5)
  assert.equal(f.finishes[0].p_needs_extra, false)
  assert.deepEqual((f.finishes[0].p_usage as DbParams).prompt_tokens_details, { cached_tokens: 4 })
  assert.ok(!JSON.stringify(f.finishes[0]).includes(API_KEY))
  await assert.rejects(memberRun(f.origin, 'A', () => executeAI(config, [{ role: 'user', content: 'Changed' }], settings)),
    { code: 'ai_idempotency_conflict' })
  assert.equal(await run('A', secondUser), 'ok')
  assert.equal(f.calls.length, 2)
})

test('network retry settles every attempt and missing usage stays absent', async (t) => {
  const f = await fixture(t)
  f.setMode('retry')
  assert.equal(await memberRun(f.origin, 'retry', () => executeAI(f.config, input, settings)), 'ok')
  assert.deepEqual(f.starts.map((item) => item.p_retry), [0, 1])
  assert.deepEqual(f.finishes.map((item) => item.p_status), ['failed', 'succeeded'])
  assert.deepEqual(f.finishes.map((item) => item.p_output_tokens), [1, 5])
  assert.equal(await memberRun(f.origin, 'retry', () => executeAI(f.config, input, settings)), 'ok')
  assert.equal(f.calls.length, 2)

  f.setMode('missing')
  assert.equal(await memberRun(f.origin, 'missing', () => executeAI(f.config, input, settings)), 'ok')
  const missing = f.finishes.at(-1)
  assert.equal(missing?.p_provider_id, 'response-missing')
  assert.equal(missing?.p_input_tokens, null)
  assert.equal(missing?.p_output_tokens, null)
  assert.equal(missing?.p_dispatched, true)
  assert.equal(usageDetails({ input_tokens: 2, output_tokens: 3, billable_image_units: 1 }).requiresReconciliation, true)
})

test('business validation retries and protected provider output never reaches a caller', async (t) => {
  const f = await fixture(t)
  f.setMode('invalid')
  const run = memberRun(f.origin, 'validate', () => executeAI(f.config, input, {
    ...settings, stream: false,
    validate(value) {
      if ((value as DbParams).value !== 'valid') throw new AiResponseError('invalid fixture', 'schema_invalid')
      return 'validated'
    }
  }))
  assert.equal(await run, 'validated')
  assert.deepEqual(f.finishes.map((item) => item.p_status), ['failed', 'succeeded'])
  f.setMode('echo')
  const result = memberRun(f.origin, 'echo', () => executeAI(f.config, input, { ...settings, stream: false }))
  await assert.rejects(result, { code: 'ai_sensitive_output' })
  assert.ok(!JSON.stringify(f.finishes.at(-1)).includes(API_KEY))
  const tooLong = [{ role: 'user' as const, content: 'x'.repeat(33_000) }]
  await assert.rejects(memberRun(f.origin, 'oversized', () => executeAI(f.config, tooLong, settings)), { code: 'ai_input_limit' })
})

test('cancelling after dispatch records a cancelled supplier attempt', async (t) => {
  const f = await fixture(t)
  f.setMode('cancel')
  const controller = new AbortController()
  const run = withAiOperation({ userId, eligible: true, request: new Request(f.origin, { signal: controller.signal }) },
    () => executeAI(f.config, input, settings))
  while (f.calls.length === 0) await new Promise<void>((resolve) => setTimeout(resolve, 5))
  controller.abort()
  await assert.rejects(run, { code: 'ai_request_cancelled' })
  assert.equal(f.finishes[0].p_status, 'cancelled')
  assert.equal(f.finishes[0].p_dispatched, true)
})

test('admin authorization precedes mutations and snapshots expose only masked credential state', async (t) => {
  const f = await fixture(t)
  const url = `${f.origin}/admin`
  const secret = 'admin-draft-secret'
  const draft = { action: 'draft', apiKey: secret, model: { ...definition, endpoint: `${f.origin}/provider`, inputPrice: '0.1234567891', outputPrice: '80' } }
  const post = (body: unknown, headers?: HeadersInit) => f.admin.POST(new Request(url, { method: 'POST', body: JSON.stringify(body), headers }))
  assert.equal((await post(draft, { Origin: 'https://untrusted.invalid', 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  assert.equal((await post({ ...draft, model: { ...draft.model, endpoint: 'https://untrusted.invalid/v1' } })).status, 400)
  assert.equal(f.drafts.length, 0)
  const response = await post(draft)
  assert.equal(response.status, 200)
  const stored = f.drafts[0]
  assert.equal(stored.p_input_price, '0.1234567891')
  assert.match(String(stored.p_encrypted_key), /^v1\.dedicated\./)
  assert.ok(!JSON.stringify(stored).includes(secret))
  assert.ok(!(await response.text()).includes(secret))
  const snapshot = await (await f.admin.GET(new Request(url))).text()
  assert.ok(!snapshot.includes(f.encrypted))
  assert.ok(!snapshot.includes(API_KEY))
  assert.match(snapshot, /"keyConfigured":true/)
  f.deny()
  assert.equal((await f.admin.GET(new Request(url))).status, 403)
  assert.equal((await post(draft)).status, 403)
  assert.equal(f.drafts.length, 1)
})


test('metered retries share one operation lease and rolling denial prevents provider dispatch', async (t) => {
  const f = await fixture(t)
  f.setQuota('rolling')
  await assert.rejects(memberRun(f.origin, 'limited', () => executeAI(f.config, input, settings)), {
    code: 'ai_member_rolling_limit'
  })
  assert.equal(f.calls.length, 0)
  f.setQuota('open')
  f.setMode('retry')
  await memberRun(f.origin, 'allows-retry', () => executeAI(f.config, input, settings))
  assert.equal(f.calls.length, 2)
  assert.equal(f.opens.length, 2)
  assert.equal(f.closes.length, 1)
  assert.equal(f.closes[0].p_id, 'metered-operation-1')
  assert.ok(f.starts.every((start) => start.p_quota_operation === 'metered-operation-1'))
  assert.deepEqual(f.starts.map((start) => start.p_retry), [0, 1])
})


test('strict deployment quotas reject legacy memberships and release the undispatched lease', async (t) => {
  const f = await fixture(t)
  process.env.IELTS_AI_STRICT_QUOTA = 'true'
  await assert.rejects(memberRun(f.origin, 'strict-legacy', () => executeAI(f.config, input, settings)),
    { code: 'ai_operation_unbounded' })
  assert.equal(f.calls.length, 0)
  assert.equal(f.starts.length, 0)
  assert.equal(f.closes.length, 1)
  assert.equal(f.closes[0].p_id, 'legacy-operation-1')
  f.setQuota('open')
  assert.equal(await memberRun(f.origin, 'strict-metered', () => executeAI(f.config, input, settings)), 'ok')
  assert.equal(f.calls.length, 1)
  assert.equal(f.starts[0].p_quota_operation, 'metered-operation-1')
})


test('strict deployment makes no operations request when the ledger RPC is unavailable', async (t) => {
  const f = await fixture(t)
  process.env.IELTS_AI_STRICT_QUOTA = 'true'
  f.disableLedger()
  const config = { ...f.config, gateway: undefined }
  await assert.rejects(withAiOperation({ userId, operations: true }, () => executeAI(config, input, settings)),
    { code: 'ai_settings_unavailable' })
  assert.equal(f.calls.length, 0)
})

test('explicit legacy unlimited membership uses the member ledger under strict production quotas', async (t) => {
  const f = await fixture(t)
  process.env.IELTS_AI_STRICT_QUOTA = 'true'
  f.allowLegacyUnlimited()
  assert.equal(await memberRun(f.origin, 'legacy-transition', () => executeAI(f.config, input, settings)), 'ok')
  assert.equal(f.starts.length, 1)
  assert.equal(f.starts[0].p_owner, 'member')
  assert.equal(f.starts[0].p_quota_operation, undefined)
  assert.equal(f.finishes.length, 1)
  assert.equal(f.closes[0].p_id, 'legacy-operation-1')
  await assert.rejects(memberRun(f.origin, 'another-account', () => executeAI(f.config, input, settings), randomUUID()),
    { code: 'ai_operation_unbounded' })
  assert.equal(f.calls.length, 1)
  f.disableLedger()
  await assert.rejects(memberRun(f.origin, 'legacy-ledger-missing', () => executeAI(f.config, input, settings)),
    { code: 'ai_settings_unavailable' })
  assert.equal(f.calls.length, 1)
})
