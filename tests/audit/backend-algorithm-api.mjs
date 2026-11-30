import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'

assert.ok(!(await readdir('.')).some(name => name === '.env' || (name.startsWith('.env.') && name !== '.env.example')))
const dbPort = Number(process.env.IELTS_BROWSER_DB_PORT || 47330)
const appOrigin = 'http://127.0.0.1:' + (dbPort + 1)
const dbOrigin = 'http://127.0.0.1:' + dbPort
const user = { id: '8fb7738d-2286-4435-8fb7-7a679c8ed228', email: 'audit@example.invalid', role: 'authenticated', aud: 'authenticated' }
const expires = Math.floor(Date.now() / 1000) + 1800
const expiry = new Date(expires * 1000).toISOString()
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
const claims = [encode({ alg: 'HS256', typ: 'JWT' }), encode({ ...user, sub: user.id, exp: expires })].join('.')
const token = claims + '.' + createHmac('sha256', 'local-fixture-only').update(claims).digest('base64url')
const cookie = 'sb-127-auth-token=base64-' + encode({ access_token: token, refresh_token: 'fixture', expires_at: expires, user })
const receipt = randomUUID()
const canonical = 'Q-T2-' + 'f'.repeat(64)
const question = { id: 'AI-T2-' + 'e'.repeat(64), taskType: 'task2', questionType: 'agree_disagree',
  title: 'Public transport', promptLead: 'Some people believe cities should fund public transport.',
  promptDetail: 'To what extent do you agree or disagree?', durationMinutes: 40, wordTarget: 250,
  topic: 'transport', generatedSource: 'ai' }
const attempts = new Set()
const calls = []
let saved = null
let trustedWrites = 0
const fixture = createServer(async (request, response) => {
  const url = new URL(request.url, dbOrigin)
  const path = url.pathname.replace('/rest/v1/', '')
  if (!path.startsWith('/auth/')) calls.push(path)
  const send = (value, status = 200) => {
    response.writeHead(status, { 'content-type': 'application/json' })
    response.end(JSON.stringify(value))
  }
  const row = value => send(request.headers.accept?.includes('vnd.pgrst.object') ? value : value ? [value] : [])
  const read = async () => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    return JSON.parse(Buffer.concat(chunks).toString())
  }
  try {
    if (path === '/auth/v1/user') return request.headers.authorization === 'Bearer ' + token ? send(user) : send({}, 401)
    if (path === 'privacy_consents') return send([{ consent_type: 'cross_border_transfer',
      consent_status: 'granted', policy_version: 'fixture', consented_at: expiry, created_at: expiry }])
    if (path === 'rpc/get_membership_access_state' || path === 'rpc/get_web_license_access_state') return row({
      profile_id: user.id, profile_email: user.email, profile_role: 'user', profile_license_status: 'active',
      profile_license_expires_at: expiry, activation_id: user.id, activation_license_id: user.id,
      activation_email: user.email, activation_activated_at: '2026-11-01T00:00:00Z',
      activation_expires_at: expiry, activation_status: 'active', activation_source: 'admin_grant',
      license_id: user.id, license_plan: 'standard', license_status: 'active', license_expires_at: expiry })
    if (path === 'writing_records') {
      assert.equal(url.searchParams.get('user_id'), request.method === 'POST' ? null : 'eq.' + user.id)
      if (request.method === 'GET') {
        const same = saved && (url.searchParams.get('request_id') === 'eq.' + saved.request_id ||
          url.searchParams.get('id') === 'eq.' + saved.id)
        return row(same ? saved : null)
      }
      const body = await read()
      assert.equal(request.headers.apikey, 'local-fixture-service')
      assert.equal(body.evaluation.scoring.assessmentId, receipt)
      if (request.method === 'PATCH') assert.equal(url.searchParams.get('updated_at'), 'eq.' + saved.updated_at)
      trustedWrites++
      saved = { ...body, updated_at: new Date().toISOString() }
      return row(saved)
    }
    if (path === 'question_identity_aliases') return row({ canonical_question_id: canonical })
    if (path === 'canonical_questions') return send([])
    if (path === 'rpc/record_user_question_completion') {
      const body = await read()
      assert.equal(body.p_assessment_id, receipt)
      assert.equal(body.p_canonical_question_id, canonical)
      assert.equal(body.p_user_id, user.id)
      const key = body.p_attempt_id + ':' + body.p_task_type
      const inserted = !attempts.has(key)
      attempts.add(key)
      return send([{ inserted_event: inserted, completion_count: 1 }])
    }
    if (path === 'rpc/adaptive_learning_context') return send({ profile: null, state: null })
    if (path === 'rpc/load_automatic_question_exclusions') return send({
      canonicalIds: [], sourceQuestionIds: [], reservedCanonicalIds: [], task2Prompts: [] })
    if (path === 'rpc/draw_shared_pool_question') {
      const query = await read()
      assert.equal(query.p_question_type, null)
      assert.equal(query.p_topic, null)
      return send([{ canonical_question_id: canonical,
        short_code: 'T2-FFFFFFFF', question_payload: { ...question, id: 'AI-T2-' + 'd'.repeat(64) } }])
    }
    return send([])
  } catch (error) {
    console.error(error)
    return send({ code: 'ASSERTION_FAILED' }, 500)
  }
})

fixture.listen(dbPort, '127.0.0.1')
await once(fixture, 'listening')
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1',
  '--port', String(dbPort + 1)], { env: { PATH: process.env.PATH, NEXT_TELEMETRY_DISABLED: '1',
  NEXT_PUBLIC_SUPABASE_URL: dbOrigin, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'local-fixture-anon',
  SUPABASE_SERVICE_ROLE_KEY: 'local-fixture-service' }, stdio: ['ignore', 'pipe', 'pipe'] })
let log = ''
for (const stream of [app.stdout, app.stderr]) stream.on('data', chunk => { log += chunk })
const post = (path, body, authenticated = true) => fetch(appOrigin + path, { method: 'POST',
  headers: { 'content-type': 'application/json', ...(authenticated ? { cookie } : {}) },
  body: JSON.stringify(body), signal: AbortSignal.timeout(10000) })
try {
  let ready = false
  for (let attempt = 0; attempt < 50 && !ready; attempt++) {
    ready = await fetch(appOrigin + '/robots.txt').then(result => result.ok, () => false)
    if (!ready) await delay(200)
  }
  assert.ok(ready, log)
  const path = '/api/user/writing-records'
  const essay = 'The synthetic transport essay meets the minimum request length for this local fixture.'
  const record = { id: randomUUID(), requestId: 'draft-audit', taskType: 'task2', title: question.title, essay,
    originalEssay: essay, prompt: question.promptLead + '\n' + question.promptDetail, promptLead: question.promptLead,
    promptDetail: question.promptDetail, questionId: question.id, questionType: question.questionType,
    submittedAt: new Date().toISOString(), wordCount: 16, durationSeconds: 60,
    evaluation: { overallBand: '6.5', bandEstimate: '6.5', summary: 'Synthetic feedback.' } }
  assert.equal((await post(path, { record }, false)).status, 401)
  assert.equal((await post(path, { record })).status, 422)
  assert.equal(trustedWrites, 0)
  record.evaluation.scoring = { algorithmVersion: 'ielts-writing-raw-v1', rawOverall: 6.5,
    rawCriteria: [6.5, 6.5, 6.5, 6.5], displayOverall: 6.5, taskType: 'task2', assessmentId: receipt }
  const accepted = await post(path, { record })
  assert.equal(accepted.status, 200, JSON.stringify(await accepted.clone().json()))
  assert.equal((await accepted.json()).record.id, record.id)
  const replay = await post(path, { record: { ...record, id: randomUUID() } })
  assert.equal(replay.status, 200, JSON.stringify(await replay.clone().json()))
  assert.equal((await replay.json()).record.id, record.id)
  assert.equal(attempts.size, 1)
  const reused = await post('/api/ai/generate-prompt', {
    taskType: 'task2', selection: { task2EssayType: 'random', task2Topic: 'random' }
  })
  assert.equal(reused.status, 200, JSON.stringify(await reused.clone().json()))
  assert.equal((await reused.json()).reused, true)
  assert.ok(!calls.includes('rpc/claim_shared_question_generation'))
  assert.ok(!calls.includes('rpc/ai_begin_call'))
  console.log(JSON.stringify({ anonymous: 401, unsigned: 422, signed: 200, replay: 200, trustedWrites,
    completionAttempts: attempts.size, poolHit: 200, outboundProviderCalls: 0 }, null, 2))
} catch (error) {
  console.error(log)
  throw error
} finally {
  app.kill()
  fixture.close()
}
