import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { chromium } from 'playwright'

const actor = { id: randomUUID(), email: 'notebook-fixture@example.invalid', role: 'authenticated', aud: 'authenticated' }
const expiresAt = Math.floor(Date.now() / 1000) + 3600
const encode = (data) => Buffer.from(JSON.stringify(data)).toString('base64url')
const unsigned = [encode({ alg: 'HS256', typ: 'JWT' }), encode({ ...actor, sub: actor.id, exp: expiresAt })].join('.')
const jwt = unsigned + '.' + createHmac('sha256', 'test-secret').update(unsigned).digest('base64url')
const cookie = 'base64-' + encode({ access_token: jwt, refresh_token: 'test-refresh', expires_at: expiresAt, user: actor })

const source = record('图表批改测试', 'task1', 'In 2010, sales increase sharply.')
const historical = record('历史报告测试', 'task2', 'The number made a rise.')
const empty = record('零错题批改测试', 'task2', 'This text contains no annotated errors.')
const pending = record('待收录批改测试', 'task2', 'This proposal make a difference.', [{
  id: 'subject-verb', start: 0, end: 32, originalText: 'This proposal make a difference.',
  replacement: 'This proposal makes a difference.', category: 'grammar',
  explanationZh: '单数主语需要第三人称单数形式。', suggestion: '修正动词', severity: 'medium'
}])

function record(title, taskType, essay, annotations = []) {
  const id = randomUUID()
  const submittedAt = new Date(Date.now() - 86_400_000).toISOString()
  const evaluation = { overallBand: '7', bandEstimate: '7', summary: '测试反馈', annotations }
  return {
    id, user_id: actor.id, title, task_type: taskType, original_essay: essay, evaluation, submitted_at: submittedAt,
    error_extracted_at: null, error_extraction_failed_at: null,
    annotations, record_data: { id, taskType, title, prompt: '', essay, evaluation, submittedAt, wordCount: 20, durationSeconds: 600 }
  }
}
source.error_extracted_at = source.submitted_at
const records = [source, historical, empty, pending]
const patterns = []
const occurrences = []
const reviews = new Map()
let failReview = false
let failRead = false
let emptyNotebook = false
let failHistory = false
let failExtract = false
let aiFailure = false
let aiCalls = 0

function addPattern(category, title, original, reference, explanation, sources, normalizedKey = randomUUID()) {
  const pattern = {
    id: randomUUID(), category, title, subcategory: null, exampleWrong: original,
    exercise: original && reference && explanation ? { original, reference, explanation, sourceRecordId: sources[0].id } : null,
    sourceRecordId: sources[0].id, description: explanation, status: 'active', nextReviewAt: new Date(0).toISOString(),
    occurrenceCount: sources.length, lastSeenAt: sources[0].submitted_at, masteryLevel: 0, independentReviewCount: 0, relapseCount: 0,
    normalizedKey
  }
  patterns.push(pattern)
  for (const row of sources) {
    occurrences.push({ id: randomUUID(), user_id: actor.id, error_pattern_id: pattern.id, writing_record_id: row.id,
      sentence_excerpt: original, correction: reference, explanation, created_at: row.submitted_at,
      source: { title: row.title, submitted_at: row.submitted_at } })
  }
  return pattern
}

const tense = addPattern('tense', '时态', source.original_essay, 'In 2010, sales increased sharply.', '已结束时间段要使用过去时。', [source, historical])
const vocab = addPattern('collocation', '搭配', historical.original_essay, 'The number rose.', '使用更自然的表达。', [historical])
const advice = addPattern('overview', '概述', null, null, '补充概述中的主要趋势。', [historical])
addPattern('cohesion', '衔接', 'The park expanded. The library shrank.', 'The park expanded, whereas the library shrank.', '用对照连接词标记关系。', [historical])

async function read(request) {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  return JSON.parse(Buffer.concat(chunks))
}

const server = createServer((request, response) => {
  respond(request, response).catch((error) => {
    console.error(error)
    if (!response.headersSent) response.writeHead(500)
    response.end()
  })
})

async function respond(request, response) {
  const url = new URL(request.url, 'http://127.0.0.1')
  const query = url.searchParams
  const eq = (key) => query.get(key)?.slice(3)
  const send = (data, status = 200, count) => {
    response.writeHead(status, {
      'content-type': 'application/json',
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, POST, PATCH, HEAD, OPTIONS',
      'access-control-allow-headers': '*',
      ...(count === undefined ? {} : { 'content-range': count === 0 ? '*/0' : `0-${count - 1}/${count}` })
    })
    response.end(request.method === 'HEAD' ? undefined : JSON.stringify(data))
  }
  const single = (data) => send(request.headers.accept?.includes('vnd.pgrst.object') ? data : data ? [data] : [])
  const fail = (message, code = 'XX000') => send({ message, code }, 503)
  if (request.method === 'OPTIONS') return send(null, 204)
  if (url.pathname === '/auth/v1/user') {
    return request.headers.authorization === `Bearer ${jwt}` ? send(actor) : send({}, 401)
  }
  if (url.pathname === '/v1/chat/completions') {
    aiCalls += 1
    const body = await read(request)
    if (aiFailure) return fail('Synthetic upstream failure')
    const task = JSON.parse(body.messages[1].content)
    assert.match(task.category, /时态|搭配/)
    const value = task.answer
      ? { targetFixed: task.answer === 'Sales rose sharply in 2010.', grammarCorrect: true, meaningPreserved: true, feedback: '答案保持原意并采用过去时。' }
      : { original: 'In 2005, attendance fall sharply.', reference: 'In 2005, attendance fell sharply.', explanation: '用过去时描述已结束的年份。' }
    return send({ choices: [{ message: { content: JSON.stringify(value) } }] })
  }

  const path = url.pathname.replace('/rest/v1/', '')
  if (path === 'rpc/ai_quota_open') return send({ state: 'legacy' })
  if (path === 'rpc/ai_resolve_model' || path === 'rpc/ai_begin_call') {
    return send({ code: 'PGRST202', message: 'Gateway migration is absent from this legacy fixture' }, 404)
  }
  if (path === 'rpc/get_membership_access_state') {
    const expiry = new Date(expiresAt * 1000).toISOString()
    return single({
      profile_id: actor.id, profile_email: actor.email, profile_role: 'user', profile_license_status: 'active',
      profile_license_expires_at: expiry, activation_id: actor.id, activation_license_id: actor.id,
      activation_email: actor.email, activation_activated_at: source.submitted_at, activation_expires_at: expiry,
      activation_status: 'active', license_id: actor.id, license_plan: 'standard', license_status: 'active',
      license_expires_at: expiry, activation_source: 'admin_grant'
    })
  }
  if (path === 'rpc/list_recent_writing_record_summaries') {
    return send(records.map((row) => ({ ...row, processing_status: 'complete' })))
  }
  if (path === 'user_agreements') return send([{ agreement_type: 'privacy', agreement_version: '2026-11-03', accepted_at: source.submitted_at }])
  if (path === 'writing_records') {
    const row = records.find(({ id }) => id === eq('id'))
    if (request.method === 'POST') {
      const body = await read(request)
      const existing = records.find(({ id }) => id === body.id)
      const saved = { ...existing, ...body, updated_at: new Date().toISOString() }
      if (existing) Object.assign(existing, saved)
      else records.push(saved)
      return single(saved)
    }
    if (request.method === 'PATCH') {
      if (row && !row.error_extracted_at) Object.assign(row, await read(request))
      return send(null, 204)
    }
    if (query.has('request_id')) return single(records.find(({ request_id }) => request_id === eq('request_id')))
    if (request.method === 'HEAD') {
      const eligible = query.has('error_extracted_at') ? records.filter((item) => item.error_extracted_at !== null) : records
      return send(null, 200, eligible.length)
    }
    if (query.get('error_extracted_at') === 'is.null') {
      if (failHistory) return fail('Injected analysis error')
      const remaining = records.filter((item) => !item.error_extracted_at)
      return send(remaining.slice(0, 3), 200, remaining.length)
    }
    return single(row)
  }
  if (path === 'writing_error_patterns') {
    if (request.method === 'HEAD') return send(null, 200, patterns.length)
    const match = patterns.find(({ id }) => id === eq('id'))
    return single(match)
  }
  if (path === 'writing_error_occurrences') {
    const recordFilter = query.get('writing_record_id')
    const matches = occurrences.filter((entry) => (!eq('error_pattern_id') || entry.error_pattern_id === eq('error_pattern_id'))
      && (!recordFilter || (recordFilter.startsWith('neq.')
        ? entry.writing_record_id !== recordFilter.slice(4) : entry.writing_record_id === recordFilter.slice(3))))
    return send(matches, 200, matches.length)
  }
  if (path === 'rpc/save_writing_error_occurrences') {
    if (failExtract) return fail('Injected extraction failure')
    const args = await read(request)
    const row = records.find(({ id }) => id === args.p_record_id)
    assert.ok(row)
    let added = 0
    if (!row.error_extracted_at) for (const error of args.p_errors) {
      const pattern = addPattern(error.category, error.title, error.exampleWrong, error.exampleCorrect, error.description, [row])
      if (!pattern.exercise && error.exampleWrong && error.description && ['delete', 'knowledge'].includes(error.kind)) {
        pattern.exercise = { original: error.exampleWrong, reference: null, explanation: error.description, sourceRecordId: row.id }
      }
      if (pattern.exercise) pattern.exercise.kind = error.kind
      occurrences.at(-1).exercise_kind = error.kind
      added += 1
    }
    row.error_extracted_at = new Date().toISOString()
    const total = occurrences.filter(({ writing_record_id }) => writing_record_id === row.id).length
    return send({ extracted: added, total, alreadyExtracted: added === 0 && total > 0 })
  }
  if (path === 'rpc/error_notebook_exercise') {
    const args = await read(request)
    const item = patterns.find(({ id }) => id === args.p_pattern_id)
    if (!item?.exercise) return send(null)
    if (args.p_record_id && !occurrences.some((row) =>
      row.error_pattern_id === item.id && row.writing_record_id === args.p_record_id)) return send(null)
    return send({ ...item.exercise, sourceRecordId: args.p_record_id ?? item.sourceRecordId })
  }
  if (path === 'rpc/get_error_notebook_overview' || path === 'rpc/list_error_notebook') {
    if (failRead && path.endsWith('list_error_notebook')) return fail('Injected list error')
    const args = await read(request)
    assert.equal(args.p_user_id, actor.id)
    const scoped = emptyNotebook ? [] : patterns.filter(({ id }) => !args.p_record_id || occurrences.some((entry) =>
      entry.error_pattern_id === id && entry.writing_record_id === args.p_record_id))
    const due = (item) => item.exercise && item.status !== 'archived' && Date.parse(item.nextReviewAt) <= Date.now()
    if (path.endsWith('overview')) return send({
      recordTitle: records.find(({ id }) => id === args.p_record_id)?.title ?? null,
      total: scoped.length, due: scoped.filter(due).length, mastered: 0,
      frequent: [{ category: 'tense', essays: scoped.length ? 1 : 0 }],
      recurring: [{ id: tense.id, category: 'tense', essays: 2, relapses: 0 }],
      recentlyMastered: [], byTask: { task1: 1, task2: args.p_record_id ? 0 : 1 },
      trend: args.p_record_id ? [] : [{ week: '2026-11-23', essays: 2 }]
    })
    const filtered = scoped.filter((item) => (!args.p_category || item.category === args.p_category)
      && (!args.p_status || item.status === args.p_status) && (!args.p_due || due(item)))
    const results = filtered.slice(args.p_offset, args.p_offset + args.p_limit).map((item) => ({
      ...item, isDue: !!due(item), reviewCount: [...reviews.values()].filter((review) => review.p_pattern_id === item.id).length, exercise: item.exercise && { original: item.exercise.original, kind: item.exercise.kind, sourceRecordId: args.p_record_id ?? item.sourceRecordId }
    }))
    return send({ total: filtered.length, patterns: results })
  }
  if (path === 'rpc/save_error_notebook_review') {
    const args = await read(request)
    const item = patterns.find(({ id }) => id === args.p_pattern_id)
    assert.ok(item)
    if (failReview) return fail('Injected database write failure')
    const repeated = reviews.has(args.p_attempt_id)
    const canAdvance = !repeated && args.p_result === 'correct' && ['rules', 'ai'].includes(args.p_method) && !item.independentReviewCount
    if (!repeated) {
      reviews.set(args.p_attempt_id, args)
      if (canAdvance) {
        item.independentReviewCount = 1
        item.masteryLevel = 0.2
        item.status = 'improving'
      }
      item.nextReviewAt = new Date(Date.now() + 86_400_000).toISOString()
    }
    return send({
      status: item.status, independentReviewCount: item.independentReviewCount, masteryLevel: item.masteryLevel,
      nextReviewAt: item.nextReviewAt, progressUpdated: canAdvance, alreadySaved: repeated
    })
  }
  if (path === 'rpc/set_error_notebook_archived') {
    const { p_pattern_id: id, p_archive: archived } = await read(request)
    const item = patterns.find((pattern) => pattern.id === id)
    item.status = archived ? 'archived' : 'active'
    return send(item.status)
  }
  return send([])
}

server.listen(0, '127.0.0.1')
await once(server, 'listening')
const backend = 'http://127.0.0.1:' + server.address().port
const port = process.env.NOTEBOOK_E2E_PORT ?? '39118'
const frontend = 'http://127.0.0.1:' + port
const notebook = frontend + '/study-plan/errors'
const api = frontend + '/api/study-plan/errors'
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', port], {
  env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: backend, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-publishable',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service', AI_PROVIDER: 'qwen', AI_BASE_URL: backend + '/v1',
    AI_API_KEY: 'test-model-key', AI_GATEWAY_LOCAL_TEST: '1', STRIPE_SECRET_KEY: '' },
  stdio: ['ignore', 'pipe', 'pipe']
})
let serverLog = ''
for (const stream of [app.stdout, app.stderr]) stream.on('data', (chunk) => { serverLog = (serverLog + chunk).slice(-20_000) })

let browser
try {
  for (let retry = 0; retry < 60; retry += 1) {
    try {
      if ((await fetch(frontend + '/robots.txt', { signal: AbortSignal.timeout(1000) })).ok) break
    } catch {}
    if (retry === 59 || app.exitCode !== null) throw new Error('Notebook dev server could not start')
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'chrome', headless: true })

  async function open(options = {}) {
    const context = await browser.newContext(options)
    await context.addCookies([{ name: 'sb-127-auth-token', value: cookie, url: frontend }])
    const page = await context.newPage()
    page.setDefaultTimeout(15_000)
    return page
  }

  const page = await open()
  await page.goto(notebook)
  await page.getByRole('heading', { name: '时态', exact: true }).waitFor()
  assert.match(await page.getByRole('definition').first().textContent(), /4/)
  assert.equal(await page.getByText(tense.exercise.reference, { exact: true }).count(), 0)
  assert.equal(await page.locator('.error-pattern-card').filter({ hasText: '概述' }).getByRole('button', { name: '开始练习' }).count(), 0)
  const incomplete = await page.request.post(api + '/' + advice.id + '/exercise', { data: { action: 'reference' } })
  assert.equal(incomplete.status(), 409)

  await page.getByRole('combobox', { name: '状态', exact: true }).selectOption('archived')
  await page.getByRole('heading', { name: '没有符合条件的错题' }).waitFor()
  assert.equal(await page.getByRole('combobox').count(), 3)
  await page.getByRole('button', { name: '清除筛选' }).click()
  await page.getByRole('heading', { name: '时态', exact: true }).waitFor()
  failRead = true
  await page.getByRole('combobox', { name: '排序', exact: true }).selectOption('mastery')
  await page.getByRole('heading', { name: '错题加载失败' }).waitFor()
  assert.equal(await page.getByRole('combobox').count(), 3)
  failRead = false
  await page.getByRole('button', { name: '重新加载' }).click()
  await page.getByRole('heading', { name: '时态', exact: true }).waitFor()

  await page.getByText(/历史作文分析/).click()
  const analyze = page.getByRole('button', { name: '分析历史作文', exact: true })
  assert.equal(await analyze.count(), 1)
  failHistory = true
  await analyze.click()
  await page.getByText('待收录写作读取失败。').waitFor()
  assert.ok(await page.getByRole('button', { name: '重试分析' }).isEnabled())
  failHistory = false
  console.log('PASS persistent filters, clear and retry states, a single historical analysis action, incomplete practice blocked')

  await page.getByRole('button', { name: '开始今日复习' }).click()
  const modal = page.getByRole('dialog')
  await modal.getByText('第 1 / 3 题').waitFor()
  await modal.getByRole('textbox', { name: '你的作答' }).fill(tense.exercise.original)
  const beforeAI = aiCalls
  await modal.getByRole('button', { name: '提交答案' }).click()
  await modal.getByText('规则判定 · 还需改进').waitFor()
  await modal.getByText('复习已保存，掌握度 0%').waitFor()
  assert.equal(aiCalls, beforeAI)
  await modal.getByRole('button', { name: '下一题' }).click()
  await modal.getByText('第 2 / 3 题').waitFor()
  assert.equal(await modal.getByRole('textbox').inputValue(), '')
  await modal.getByRole('button', { name: '跳过' }).click()
  await modal.getByText('第 3 / 3 题').waitFor()
  await modal.getByRole('button', { name: '查看专项解析' }).click()
  await modal.getByRole('button', { name: '标记已回顾' }).click()
  await modal.getByRole('button', { name: '查看复习总结' }).click()
  await modal.getByText(/已保存 2 \/ 3 题/).waitFor()
  await modal.getByText('专项分析 1 题').waitFor()
  await modal.getByRole('button', { name: '完成', exact: true }).click()
  console.log('PASS unchanged answer, consecutive practice, skipped item and knowledge review summary')

  const tenseCard = page.locator('.error-pattern-card').filter({ has: page.getByRole('heading', { name: '时态', exact: true }) })
  await tenseCard.getByRole('button', { name: '开始练习' }).click()
  const alternative = 'Sales rose sharply in 2010.'
  await modal.getByRole('textbox').fill(alternative)
  const storedBefore = reviews.size
  aiFailure = true
  await modal.getByRole('button', { name: '提交答案' }).click()
  await modal.getByText(/AI 暂时无法判定/).waitFor()
  assert.equal(reviews.size, storedBefore)
  assert.equal(await modal.getByRole('textbox').inputValue(), alternative)
  assert.ok(await modal.getByRole('button', { name: '查看参考答案并自评' }).isEnabled())

  aiFailure = false
  failReview = true
  const failed = page.waitForResponse((res) => res.url().endsWith('/review') && res.request().method() === 'POST')
  await modal.getByRole('button', { name: '重新判定作答' }).click()
  const failedResponse = await failed
  assert.equal(failedResponse.status(), 503)
  const payload = failedResponse.request().postDataJSON()
  assert.equal(reviews.size, storedBefore)
  await modal.getByText('AI 判定 · 判定正确').waitFor()
  await modal.getByText(/复习进度保存失败/).waitFor()
  await modal.getByText(alternative, { exact: true }).waitFor()
  assert.equal(await modal.getByRole('button', { name: '下一题' }).count(), 0)

  failReview = false
  const requestsBeforeRetry = aiCalls
  await modal.getByRole('button', { name: '重试保存' }).click()
  await modal.getByText('复习已保存，掌握度 20%').waitFor()
  assert.equal(aiCalls, requestsBeforeRetry)
  const repeated = await Promise.all([1, 2].map(() => page.request.post(api + '/' + tense.id + '/review', { data: payload })))
  for (const result of repeated) assert.equal((await result.json()).alreadySaved, true)
  assert.equal(reviews.size, storedBefore + 1)
  const forged = await page.request.post(api + '/' + tense.id + '/review', {
    data: { ...payload, attemptId: randomUUID() }
  })
  assert.equal(forged.status(), 409)
  await modal.getByRole('button', { name: '关闭' }).click()
  console.log('PASS AI alternative accepted, upstream failure did not write, database failure retained answer, retry/duplicate did not regrade or inflate progress')

  const vocabCard = page.locator('.error-pattern-card').filter({ has: page.getByRole('heading', { name: '搭配', exact: true }) })
  await vocabCard.getByRole('button', { name: '开始练习' }).click()
  await modal.getByRole('textbox').fill('The figure went up.')
  aiFailure = true
  await modal.getByRole('button', { name: '提交答案' }).click()
  await modal.getByText(/AI 暂时无法判定/).waitFor()
  await modal.getByRole('button', { name: '查看参考答案并自评' }).click()
  await modal.getByText(vocab.exercise.reference, { exact: true }).waitFor()
  await modal.getByRole('button', { name: '我已理解' }).click()
  await modal.getByText('复习已保存，掌握度 0%').waitFor()
  assert.equal([...reviews.values()].at(-1).p_method, 'self')
  await modal.getByRole('button', { name: '关闭' }).click()
  aiFailure = false
  console.log('PASS reference and self-assessment fallback stays separate from objective mastery')

  await page.goto(notebook + '?record=' + source.id)
  await page.getByRole('link', { name: source.title, exact: true }).waitFor()
  assert.equal(await page.getByRole('definition').first().textContent(), '1')
  assert.equal(await page.locator('.error-pattern-card').count(), 1)
  await page.getByRole('button', { name: '查看解析' }).click()
  const currentExample = modal.getByRole('heading', { name: '本篇例句' }).locator('..')
  const otherExample = modal.getByRole('heading', { name: '其他作文中的例句' }).locator('..')
  assert.equal(await currentExample.getByRole('link', { name: new RegExp(source.title) }).getAttribute('href'), '/result?id=' + source.id)
  assert.equal(await otherExample.getByRole('link', { name: new RegExp(historical.title) }).getAttribute('href'), '/result?id=' + historical.id)
  await modal.getByRole('button', { name: '生成同类专项练习' }).click()
  await modal.getByRole('heading', { name: '同类专项练习' }).waitFor()
  await modal.getByText('In 2005, attendance fall sharply.', { exact: true }).waitFor()
  assert.equal(await modal.getByText('In 2005, attendance fell sharply.', { exact: true }).count(), 0)
  await modal.getByRole('button', { name: '关闭' }).click()
  await page.getByRole('button', { name: '查看全部错题' }).click()
  await page.getByRole('heading', { name: '搭配', exact: true }).waitFor()
  await page.locator('.error-pattern-card').filter({ hasText: '搭配' }).getByRole('button', { name: '归档' }).click()
  await page.getByRole('combobox', { name: '状态', exact: true }).selectOption('archived')
  await page.getByRole('button', { name: '恢复', exact: true }).click()
  await page.getByRole('heading', { name: '没有符合条件的错题' }).waitFor()
  console.log('PASS report scope, source links, fresh generated exercise, archive and restore')

  await page.goto(frontend + '/result?id=' + empty.id)
  await page.getByText('尚未收录', { exact: true }).waitFor()
  failExtract = true
  await page.getByRole('button', { name: '收录到错题本' }).click()
  await page.getByText('收录失败', { exact: true }).waitFor()
  await page.reload()
  await page.getByText('收录失败', { exact: true }).waitFor()
  failExtract = false
  await page.getByRole('button', { name: '重试收录' }).click()
  await page.getByText('本篇暂无可收录错题').waitFor()
  await page.reload()
  await page.getByText('本篇暂无可收录错题').waitFor()
  assert.equal(await page.getByRole('link', { name: '查看本篇错题' }).count(), 0)

  const extraction = { data: { writingRecordId: pending.id } }
  const collect = await Promise.all([1, 2].map(() => page.request.post(api + '/extract', extraction)))
  assert.deepEqual(await Promise.all(collect.map(async (response) => (await response.json()).total)), [1, 1])
  assert.equal(patterns.find((pattern) => pattern.sourceRecordId === pending.id)?.category, 'subject_verb_agreement')
  await page.goto(frontend + '/result?id=' + pending.id)
  await page.getByText('已收录 1 条错题', { exact: true }).waitFor()
  await page.getByRole('link', { name: '查看本篇错题', exact: true }).click()
  await page.waitForURL('**/study-plan/errors?record=' + pending.id)
  console.log('PASS persistent failure/retry, zero-result reload, idempotent extraction, permanent report link')

  await page.goto(frontend + '/history')
  const report = page.locator('.history-card').filter({ has: page.getByRole('heading', { name: source.title }) })
  await report.getByRole('link', { name: '查看详情' }).click()
  await page.getByRole('heading', { name: source.title }).waitFor()
  await page.getByText('已收录 1 条错题', { exact: true }).waitFor()
  console.log('PASS historical list opens the original grading report and retains its notebook status')

  const phone = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
  await phone.goto(notebook)
  const first = phone.locator('.error-pattern-card').first()
  await first.waitFor()
  await phone.getByRole('button', { name: '开始今日复习' }).waitFor()
  await phone.getByText(/历史作文分析/).waitFor()
  await phone.evaluate(() => document.fonts.ready)
  const bounds = await first.boundingBox()
  if (process.env.NOTEBOOK_MOBILE_SCREENSHOT) await phone.screenshot({ path: process.env.NOTEBOOK_MOBILE_SCREENSHOT })
  assert.ok(bounds && bounds.y < 422, `first mobile card is at ${bounds?.y}px; it should start in the first half of the viewport`)
  const fits = () => document.documentElement.scrollWidth <= window.innerWidth
  assert.equal(await phone.evaluate(fits), true)
  await first.getByRole('button', { name: '开始练习' }).click()
  const mobileModal = phone.getByRole('dialog')
  await mobileModal.getByRole('textbox').fill(tense.exercise.reference)
  await phone.setViewportSize({ width: 390, height: 420 })
  const submit = mobileModal.getByRole('button', { name: '提交答案' })
  await phone.waitForFunction(() => {
    const button = document.querySelector('dialog[open] button[type=submit]')
    const bounds = button?.getBoundingClientRect()
    return bounds && bounds.top >= 0 && bounds.bottom <= window.innerHeight
  }).catch(async (error) => {
    const layout = await mobileModal.evaluate((dialog) => ({
      height: window.innerHeight, viewport: window.visualViewport?.height,
      bounds: dialog.getBoundingClientRect().toJSON(), maxHeight: getComputedStyle(dialog).maxHeight,
      style: dialog.getAttribute('style'), action: dialog.querySelector('button[type=submit]')?.getBoundingClientRect().toJSON()
    }))
    if (process.env.NOTEBOOK_MOBILE_SCREENSHOT) await phone.screenshot({ path: process.env.NOTEBOOK_MOBILE_SCREENSHOT.replace('.png', '-review.png') })
    throw new Error('Submit did not fit reduced viewport: ' + JSON.stringify(layout), { cause: error })
  })
  assert.equal(await phone.evaluate(fits), true)
  await submit.click()
  await mobileModal.getByText('规则判定 · 判定正确').waitFor()
  console.log(`PASS desktop Chrome and 390px mobile viewport; first card top ${Math.round(bounds.y)}px, no horizontal overflow, action visible at reduced height`)

  const topic = 'It remains difficult to compare these options.'
  const offTopic = 'My favourite food is chocolate cake.'
  const completeEssay = topic + '\n\n' + offTopic
  const auto = record('自动收录测试', 'task2', completeEssay, [{
    id: 'structural', start: 0, end: topic.length, originalText: topic,
    replacement: topic, category: 'coherence', scoreCriterion: 'Coherence and Cohesion',
    explanationZh: '补充比较前的过渡句。', suggestion: '明确比较维度。', severity: 'medium'
  }, {
    id: 'remove', start: topic.length + 2, end: completeEssay.length, originalText: offTopic,
    replacement: offTopic, category: 'task-response', scoreCriterion: 'Task Response',
    explanationZh: '删除整个段落，与题目无关。', suggestion: '删除整段。', severity: 'medium'
  }])
  const saved = await page.request.post(frontend + '/api/user/writing-records', { data: { record: auto.record_data } })
  assert.equal(saved.status(), 200)
  await page.waitForFunction(async (recordId) => {
    const result = await fetch('/api/study-plan/errors/extract?writingRecordId=' + recordId).then((response) => response.json())
    return result.status === 'collected' && result.total === 2
  }, auto.id)
  const replays = await Promise.all([1, 2].map(() => page.request.post(api + '/extract', { data: { writingRecordId: auto.id } })))
  for (const response of replays) assert.equal((await response.json()).extracted, 0)
  await page.goto(notebook + '?record=' + auto.id)
  const analysisCard = page.locator('.error-pattern-card').filter({ has: page.getByRole('heading', { name: '衔接', exact: true }) })
  await analysisCard.waitFor()
  assert.equal(await analysisCard.getByText('衔接', { exact: true }).count(), 1)
  await analysisCard.getByRole('button', { name: '开始练习' }).click()
  assert.equal(await modal.getByRole('textbox').count(), 0)
  await modal.getByRole('button', { name: '查看专项解析' }).click()
  await modal.getByRole('heading', { name: '专项解析' }).waitFor()
  assert.equal(await modal.getByText(topic, { exact: true }).count(), 1)
  assert.equal(await modal.getByText('参考答案', { exact: true }).count(), 0)
  await modal.getByRole('button', { name: '关闭' }).click()
  const deletionCard = page.locator('.error-pattern-card').filter({ has: page.getByRole('heading', { name: '任务回应', exact: true }) })
  await deletionCard.getByText('建议删除', { exact: true }).waitFor()
  await deletionCard.getByRole('button', { name: '查看解析' }).click()
  await modal.getByText('建议删除', { exact: true }).waitFor()
  assert.equal(await modal.getByText('参考改法', { exact: true }).count(), 0)
  await modal.getByRole('button', { name: '关闭' }).click()
  console.log('PASS automatic collection, manual retries, nonduplicated category, same-text analysis and explicit deletion')

  emptyNotebook = true
  await page.goto(notebook)
  const clearFilters = page.getByRole('button', { name: '清除筛选' })
  await clearFilters.waitFor()
  await clearFilters.click()
  await page.getByRole('heading', { name: '尚未收录任何错题' }).waitFor()
  assert.equal(await page.getByRole('combobox').count(), 3)
  assert.equal(await page.getByRole('button', { name: '清除筛选' }).count(), 0)
  console.log('PASS never-collected state stays distinct from a filtered empty list')
} catch (error) {
  console.error(serverLog)
  throw error
} finally {
  await browser?.close()
  app.kill()
  server.close()
}
