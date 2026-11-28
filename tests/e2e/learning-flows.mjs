import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { register } from 'node:module'
import { chromium } from 'playwright'

const visualDirectory = process.env.UI_CAPTURE_DIR
const visual = visualDirectory
  ? await import('./task1-visual.mjs')
  : null

if (visual) register('../alias-loader.mjs', import.meta.url)
const visualQuestions = visual ? await visual.loadVisualQuestions() : new Map()

const actorId = '0c8c3553-cc77-4b6c-a727-8c63af98e3ee'
const recordId = '1185ddc4-edf9-43ca-8531-f169337e24ea'
const expiry = new Date(Date.now() + 86_400_000).toISOString()
const user = { id: actorId, aud: 'authenticated', email: 'regression@example.invalid', role: 'authenticated' }
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const expireInSeconds = Math.floor(Date.now() / 1000) + 3600
const data = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: actorId, email: user.email, aud: 'authenticated', role: 'authenticated', exp: expireInSeconds })}`
const jwt = `${data}.${createHmac('sha256', 'local-fixture-secret').update(data).digest('base64url')}`
const cookie = `base64-${encode({ access_token: jwt, refresh_token: 'local-fixture-token', token_type: 'bearer', expires_at: expireInSeconds, user })}`

const task1Essay = 'The table shows a rise in the number of rail passengers.'
const task2Essay = 'Public transport can help communities when routes are reliable.'
function evaluation(score, criterion, text) {
  return {
    overallBand: String(score), bandEstimate: String(score), summary: `反馈 ${criterion}`,
    criteria: { [criterion]: { score: String(score), feedback: '任务评分' } },
    annotations: [{
      id: 'same-id-across-tasks', start: 0, end: text.length, originalText: text,
      replacement: text.toUpperCase(), category: 'grammar', severity: 'medium',
      scoreCriterion: 'Grammatical Range and Accuracy', explanationZh: '标注', suggestion: '修改'
    }]
  }
}
const record = {
  id: recordId, ownerUserId: actorId, deviceId: 'fixture', taskType: 'mock',
  title: '回归测试模考', prompt: '', essay: `${task1Essay}\n${task2Essay}`,
  submittedAt: new Date().toISOString(), durationSeconds: 3600, wordCount: 18,
  evaluation: { overallBand: '6.5', bandEstimate: '6.5' },
  components: {
    task1: { essay: task1Essay, evaluation: evaluation(5, 'taskAchievement', 'The table') },
    task2: { essay: task2Essay, evaluation: evaluation(7, 'taskResponse', 'Public transport') }
  }
}

const drafts = new Map()
const records = new Map([[recordId, {
  id: recordId, user_id: actorId, original_essay: record.essay, evaluation: record.evaluation, record_data: record
}]])
if (visual) {
  for (const [id, question] of visualQuestions) {
    const idForReport = visual.visualReportId(id)
    const visualRecord = {
      ...record,
      id: idForReport,
      taskType: 'task1',
      title: question.title,
      questionId: question.image ? `fixture-${question.id}` : question.id,
      questionType: question.questionType,
      essay: task1Essay,
      evaluation: evaluation(5, 'taskAchievement', 'The table'),
      components: undefined,
      chartSpec: question.chartSpec,
      processSpec: question.processSpec,
      mapSpec: question.image ? undefined : question.mapSpec,
      imageUrl: question.image
    }
    records.set(idForReport, {
      id: idForReport, user_id: actorId, original_essay: task1Essay,
      evaluation: visualRecord.evaluation, record_data: visualRecord
    })
  }
}

let submittedMock
const readBody = async (request) => {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  return JSON.parse(Buffer.concat(chunks))
}
let consents = []
let deletionCount = 0
const fixture = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1')
  const headers = {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'access-control-allow-headers': '*'
  }
  const send = (body, status = 200) => {
    response.writeHead(status, headers)
    response.end(JSON.stringify(body))
  }
  if (request.method === 'OPTIONS') return send(null)
  if (url.pathname === '/auth/v1/user') {
    return request.headers.authorization === `Bearer ${jwt}` ? send(user) : send({}, 401)
  }
  const acceptObject = request.headers.accept?.includes('vnd.pgrst.object')
  const row = (value) => send(acceptObject ? value : value ? [value] : [])
  const table = url.pathname.replace('/rest/v1/', '')
  if (table === 'rpc/get_membership_access_state') return row({
    profile_id: actorId, profile_email: user.email, profile_role: 'user', profile_license_status: 'active',
    profile_license_expires_at: expiry, activation_id: actorId, activation_license_id: actorId,
    activation_email: user.email, activation_activated_at: new Date().toISOString(),
    activation_expires_at: expiry, activation_status: 'active', license_id: actorId,
    license_plan: 'standard', license_status: 'active', license_expires_at: expiry, activation_source: 'admin_grant'
  })
  if (table === 'writing_records' && url.searchParams.get('select')?.includes('mock_task1:')) return send(
    Array.from({ length: 5 }, (_, index) => ({
      id: `trend-${index}`, task_type: 'task2', submitted_at: new Date(Date.now() - index * 86_400_000).toISOString(),
      processing_status: 'complete', evaluation: evaluation(7 - index * 0.5, 'taskResponse', 'Example')
    }))
  )
  if (table === 'writing_records') {
    if (request.method === 'POST') {
      const body = await readBody(request)
      records.set(body.id, body)
      submittedMock = body.record_data
      if (body.record_data.submittedDraftId) drafts.delete(body.record_data.submittedDraftId)
      return row(body)
    }
    const id = url.searchParams.get('id')?.slice(3)
    const requestId = url.searchParams.get('request_id')?.slice(3)
    return row(id ? records.get(id) : [...records.values()].find((item) => item.request_id === requestId && requestId))
  }
  if (table === 'user_agreements') return send([
    { agreement_type: 'privacy', agreement_version: '2026-11-03', accepted_at: '2026-11-03T00:00:00Z' }
  ])
  if (table === 'privacy_consents') return send(consents)
  if (table === 'past_paper_questions') {
    const id = url.searchParams.get('id')
    return row(id === 'eq.kuwait-letter-fixture' ? {
      id: 'kuwait-letter-fixture', title: 'General Training 写作测试', task_type: 'task1_general',
      question_text: 'You recently borrowed a camera from a friend.\nWrite a letter to your friend explaining what happened.',
      task1_visual_types: null, task1_visual_data: null, status: 'published', is_visible: true
    } : null)
  }
  if (table === 'study_plan_tasks') {
    const taskId = url.searchParams.get('id')?.slice(3)
    const visualQuestion = visualQuestions.get(taskId?.replace(/^mock-/, ''))
    const isTask2 = taskId === 'adaptive-task2'
    const isMock = taskId === 'adaptive-mock' || Boolean(taskId?.startsWith('mock-'))
    const assignedTask1 = {
      id: 'assigned-letter', taskType: 'task1', title: 'Adaptive assigned letter',
      promptLead: 'You borrowed a camera. Write a letter to your friend.',
      promptDetail: 'Explain what happened, apologise, and propose a solution.',
      durationMinutes: 20, wordTarget: 150, questionType: 'letter', trainingType: 'general'
    }
    const assignedTask2 = {
      id: 'assigned-essay', taskType: 'task2', title: 'Adaptive assigned essay',
      promptLead: 'Some people want free public transport.',
      promptDetail: 'To what extent do you agree or disagree?',
      durationMinutes: 40, wordTarget: 250, questionType: 'agree_disagree'
    }
    return row({
      id: taskId, task_type: isMock ? 'full_test' : isTask2 ? 'task2' : 'task1', writing_mode: isMock ? null : isTask2 ? 'task2' : 'task1',
      question_id: isMock ? 'assigned-letter+assigned-essay' : 'assigned-letter',
      question_source: 'question_bank', status: 'in_progress', training_reason: { timed: isMock },
      assigned_questions: {
        ...(!isTask2 ? { task1: { actual: 'question_bank', question: visualQuestion ?? assignedTask1 } } : {}),
        ...(isMock || isTask2 ? { task2: { actual: 'question_bank', question: assignedTask2 } } : {})
      }
    })
  }
  if (table === 'writing_drafts') {
    const id = url.searchParams.get('id')?.slice(3)
    return id ? row(drafts.get(id)) : send([...drafts.values()])
  }
  if (table === 'rpc/sync_writing_draft') {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const args = JSON.parse(Buffer.concat(chunks))
    const timestamp = new Date().toISOString()
    drafts.set(args.p_id, { id: args.p_id, task_type: args.p_task_type, draft_data: args.p_draft_data, created_at: timestamp, updated_at: timestamp })
    return send({ updatedAt: timestamp })
  }
  if (table === 'rpc/change_learning_transfer_consent') {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const args = JSON.parse(Buffer.concat(chunks))
    assert.equal(args.p_user_id, actorId)
    consents = [{
      consent_type: 'cross_border_transfer', policy_version: args.p_version,
      consent_status: args.p_granted ? 'granted' : 'withdrawn',
      withdrawn_at: args.p_granted ? null : new Date().toISOString()
    }]
    return send(null)
  }
  if (table === 'rpc/delete_user_learning_data') {
    deletionCount += 1
    drafts.clear()
    return send(null)
  }
  return send([])
})

fixture.listen(0, '127.0.0.1')
await once(fixture, 'listening')
const frontendPort = process.env.E2E_PORT ?? '39117'
const frontend = `http://127.0.0.1:${frontendPort}`
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', frontendPort], {
  env: {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${fixture.address().port}`,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'local-fixture-anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'local-fixture-service-key',
    STRIPE_SECRET_KEY: '', AI_API_KEY: ''
  },
  stdio: ['ignore', 'pipe', 'pipe']
})
let serverLog = ''
for (const stream of [app.stdout, app.stderr]) stream.on('data', (chunk) => { serverLog = (serverLog + chunk).slice(-15_000) })

let browser
try {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      if ((await fetch(frontend + '/robots.txt', { signal: AbortSignal.timeout(1000) })).ok) break
    } catch {}
    if (app.exitCode !== null || attempt === 59) throw new Error('Local Next.js server failed to start')
    await new Promise((resolve) => setTimeout(resolve, 500))
  }

  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'chrome', headless: true })
  async function testDevice(options = {}) {
    const context = await browser.newContext(options)
    await context.addCookies([{ name: 'sb-127-auth-token', value: cookie, url: frontend }])
    const page = await context.newPage()
    page.setDefaultTimeout(visual ? 60_000 : 20_000)
    return page
  }

  if (visual) {
    await visual.captureUi({ browser, frontend, testDevice, recordId, directory: visualDirectory, visualQuestions })
  } else {
    await runLearningFlows()
  }

  async function runLearningFlows() {
    const anon = await browser.newPage()
    assert.match((await anon.request.get(frontend + '/api/user/privacy-consents')).status().toString(), /^401$/)
    for (const [from, to] of [['/mock?test=1', '/write/mock?test=1'], ['/questions', '/ielts/past-papers']]) {
      const response = await anon.request.get(frontend + from, { maxRedirects: 0 })
      assert.equal(response.status(), 307)
      assert.equal(response.headers().location, to)
    }
    await anon.close()
    console.log('PASS compatibility routes and anonymous API access')

    const page = await testDevice()
    await page.goto(frontend + '/result?id=' + recordId)
    const taskTabs = page.getByRole('tablist', { name: '模考任务切换' })
    await taskTabs.getByRole('tab', { name: 'Task 1' }).waitFor()
    await page.getByRole('tab', { name: '原文' }).click()
    assert.equal(await page.locator('.original-essay-text').textContent(), task1Essay)
    assert.equal(await page.locator('.result-score-value').textContent(), '5')
    await taskTabs.getByRole('tab', { name: 'Task 2' }).click()
    assert.equal(await page.locator('.original-essay-text').textContent(), task2Essay)
    assert.equal(await page.locator('.result-score-value').textContent(), '7')
    await page.getByRole('tab', { name: '批改标注' }).click()
    assert.match(await page.locator('.result-document-content').textContent(), /Public transport/)
    console.log('PASS independent mock scores, essays, and annotations')

    await page.goto(frontend + '/write/task1?pastPaper=kuwait-letter-fixture')
    const editor = page.getByRole('textbox', { name: 'task1 writing editor' })
    await editor.waitFor()
    await editor.fill('Dear Sam, this paragraph is the cross-device draft from a test account.')
    const draftResponse = await page.waitForResponse((res) => res.request().method() === 'PUT' && res.url().endsWith('/api/user/writing-drafts'))
    assert.equal(draftResponse.status(), 200)
    const draftId = new URL(page.url()).searchParams.get('draft')
    assert.ok(draftId)
    const secondDevice = await testDevice()
    await secondDevice.goto(frontend + '/write/task1?draft=' + draftId)
    assert.match(await secondDevice.getByRole('textbox', { name: 'task1 writing editor' }).inputValue(), /cross-device draft/)
    await secondDevice.context().close()
    await page.goto(frontend + '/write/task1?pastPaper=missing')
    await page.getByRole('heading', { name: '暂时无法加载题目' }).waitFor()
    assert.match(page.url(), /pastPaper=missing/)
    console.log('PASS General Training, cross-device draft recovery, and visible invalid-question state')

    await page.goto(frontend + '/write/task1?studyPlanTaskId=adaptive-task')
    await page.getByRole('textbox', { name: 'task1 writing editor' }).waitFor()
    await page.getByText('不限时', { exact: true }).waitFor()
    assert.match(await page.locator('main').textContent(), /You borrowed a camera/)
    console.log('PASS adaptive question snapshot restores the assigned prompt with untimed practice')

    const mockEssay1 = (task1Essay + ' ').repeat(16).trim()
    const mockEssay2 = (task2Essay + ' ').repeat(29).trim()
    const gradeRequests = []
    await page.route('**/api/ai/evaluate', async (route) => {
      const input = route.request().postDataJSON()
      gradeRequests.push(input)
      const grading = input.taskType === 'task1'
        ? evaluation(5, 'taskAchievement', 'The table')
        : evaluation(7, 'taskResponse', 'Public transport')
      await route.fulfill({ json: grading })
    })
    await page.goto(frontend + '/write/mock?studyPlanTaskId=adaptive-mock')
    await page.getByRole('textbox', { name: 'task1 writing editor' }).fill(mockEssay1)
    await page.getByRole('tab', { name: 'Task 2', exact: true }).click()
    await page.getByRole('textbox', { name: 'task2 writing editor' }).fill(mockEssay2)
    const submissionDraftId = new URL(page.url()).searchParams.get('draft')
    await page.getByRole('button', { name: '提交测试' }).click()
    await page.waitForURL('**/result?id=*', { timeout: 30_000 })
    await page.locator('.result-score-value').waitFor()
    assert.deepEqual(gradeRequests.map(({ taskType, essay }) => [taskType, essay]), [['task1', mockEssay1], ['task2', mockEssay2]])
    assert.equal(submittedMock.components.task1.essay, mockEssay1)
    assert.equal(submittedMock.components.task2.essay, mockEssay2)
    assert.ok(submissionDraftId)
    assert.equal(drafts.has(submissionDraftId), false)
    console.log('PASS complete mock submission, separate grading requests, persisted reports and draft cleanup')

    await page.goto(frontend + '/analytics')
    await page.getByRole('heading', { name: 'IELTS 分数趋势（最近 5 次）' }).waitFor()
    assert.equal(await page.locator('.chart-point').count(), 5)
    const axis = await page.locator('.chart-axis').boundingBox()
    const chart = await page.locator('.line-chart svg').boundingBox()
    assert.ok(axis && chart && axis.x + axis.width < chart.x, 'the plot has its own area separate from the axis')
    console.log('PASS analytics labels match the five fixture records and Y-axis does not overlap')

    await page.goto(frontend + '/settings')
    await page.getByRole('button', { name: '撤回跨境传输同意' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '确认', exact: true }).click()
    await page.getByText('已撤回跨境传输同意。', { exact: true }).waitFor()
    await page.getByRole('button', { name: '删除全部学习记录' }).click()
    const dialog = page.getByRole('dialog')
    assert.equal(await dialog.getByRole('button', { name: '确认永久删除' }).isDisabled(), true)
    await dialog.getByRole('textbox').fill('删除全部学习记录')
    await dialog.getByRole('button', { name: '确认永久删除' }).click()
    await page.getByText('云端学习记录和此设备上的学习缓存已清除。', { exact: true }).waitFor()
    assert.equal(deletionCount, 1)
    assert.equal(drafts.size, 0)
    console.log('PASS signed-in consent withdrawal, typed confirmation, and deletion through the Next API')
  }
} catch (error) {
  process.stderr.write(serverLog)
  throw error
} finally {
  await browser?.close()
  app.kill()
  fixture.close()
}
