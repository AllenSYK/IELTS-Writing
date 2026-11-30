import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const [url, accountsFile, outputFile] = process.argv.slice(2)
assert.ok(url && accountsFile && outputFile, 'Pass the isolated Preview URL, existing test-account file and evidence output path.')
const origin = new URL(url).origin
assert.match(origin, /^https:\/\/ielts-writing-v8-staging-[a-z0-9-]+\.vercel\.app$/)
const accounts = JSON.parse(await readFile(accountsFile, 'utf8'))
const cli = process.env.IELTS_VERCEL_CLI ?? 'vercel'
const team = 'allensyks-projects'
const projectId = 'prj_qEXJX7XanbpzGYvPVK9ZvnrTzury'
const project = JSON.parse(execFileSync(cli, ['api', '/v9/projects/' + projectId, '--scope', team], {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']
}))
assert.equal(project.name, 'ielts-writing-v8-staging')
const bypass = Object.keys(project.protectionBypass ?? {}).find(key => project.protectionBypass[key].scope === 'automation-bypass')
assert.ok(bypass, 'Existing staging automation access required.')
const headers = { 'x-vercel-protection-bypass': bypass, origin }
const browser = await chromium.launch({ channel: 'chrome' })
const result = { preview: origin, checks: [] }
const write = () => writeFile(outputFile, JSON.stringify(result, null, 2) + '\n', { mode: 0o600 })
const record = async (test, input, actual) => {
  result.checks.push({ test, input, actual })
  await write()
}
const session = async () => {
  const context = await browser.newContext({ locale: 'zh-CN' })
  await context.route(target => target.origin === origin, async route => route.continue({
    headers: { ...route.request().headers(), ...headers }
  }))
  return context
}
const api = async (context, path, data) => {
  const response = await context.request.fetch(origin + path, {
    method: data === undefined ? 'GET' : 'POST', data, headers, maxRedirects: 0, timeout: 45_000
  })
  return { status: response.status(), body: await response.json().catch(() => null) }
}
const login = (context, account) => api(context, '/api/auth/login', {
  email: account.email, password: account.password, agreementsAccepted: true,
  agreementVersions: { terms: '2026-11-29', privacy: '2026-11-29' }
})
const essay = 'This synthetic essay considers how transport affects families and communities. I present a clear argument and explain the main consequences with several examples.'
const normalize = question => [question.promptLead, question.promptDetail].join('\n')
const submission = (question, draftId, text) => ({
  taskType: question.taskType, questionType: question.questionType, questionId: question.id,
  draftId, prompt: normalize(question), essay: text
})
const compact = response => ({
  status: response.status, attemptId: response.body?.attemptId, attemptIds: response.body?.attemptIds,
  resultAttempts: response.body?.results?.map(item => item.attemptId),
  error: response.body?.error ?? response.body?.code, questionId: response.body?.question?.id,
  canonicalQuestionId: response.body?.canonicalQuestionId
})

async function verifyReportRecovery(learner, other, evidencePath) {
  const prior = JSON.parse(await readFile(evidencePath, 'utf8'))
  const event = prior.checks.find(item => item.test === 'Offline-provider failure and concurrent retry')
  assert.ok(event?.actual?.[0]?.attemptId)
  const recovered = await api(learner, '/api/ai/evaluate', event.input)
  await record('Replayed persisted assessment after provider failure', { attemptId: event.actual[0].attemptId }, {
    status: recovered.status, attemptId: recovered.body?.attemptId, band: recovered.body?.overallBand,
    receiptId: recovered.body?.scoring?.assessmentId
  })
  assert.equal(recovered.status, 200)
  assert.equal(recovered.body.attemptId, event.actual[0].attemptId)
  const { essay, questionId, prompt, questionType, draftId } = event.input
  const report = { id: randomUUID(), requestId: draftId, deviceId: 'closure-validation', taskType: 'task2',
    title: 'Isolated hosted report', prompt, originalEssay: essay, essay, questionId, questionType,
    durationSeconds: 120, wordCount: essay.split(' ').length, evaluation: recovered.body,
    submittedAt: new Date().toISOString(), annotationVersion: 1, acceptedChanges: [] }
  const save = await api(learner, '/api/user/writing-records', { record: report, draftId })
  const replay = await api(learner, '/api/user/writing-records', { record: { ...report, id: randomUUID() }, draftId })
  const id = save.body?.record?.id
  const read = await api(learner, '/api/user/writing-records/' + id)
  const foreign = await api(other, '/api/user/writing-records/' + id)
  await record('Signed report save, stable replay, and cross-user read denied', { recordId: id }, {
    save: save.status, replay: replay.status, read: read.status, foreign: foreign.status, replayId: replay.body?.record?.id
  })
  assert.equal(save.status, 200)
  assert.equal(replay.status, 200)
  assert.equal(replay.body.record.id, id)
  assert.equal(read.status, 200)
  assert.equal(foreign.status, 404)
}

async function verifyHistoricalBackfill(admin, userId) {
  const loginResponse = await login(admin, accounts[2])
  assert.equal(loginResponse.status, 200)
  for (const source of ['paper', 'ai', 'built_in']) {
    const input = { action: 'backfill_identities', source, limit: 150 }
    const result = await api(admin, '/api/admin/question-pool', input)
    await record('Historical source identity backfill', input, { status: result.status, backfill: result.body?.backfill })
    assert.equal(result.status, 200)
    assert.ok(result.body?.backfill?.registered > 0)
  }
  const input = { action: 'backfill_completions', userId, limit: 150 }
  const result = await api(admin, '/api/admin/question-pool', input)
  await record('Historical completion backfill', { action: input.action, limit: input.limit }, {
    status: result.status, backfill: result.body?.backfill
  })
  assert.equal(result.status, 200)
  assert.ok(result.body?.backfill?.recordedCompletions > 0)
}

async function verifyBrowserSubmission(learner) {
  const page = await learner.newPage()
  const route = '/write/task2?task2EssayType=problem_solution&task2Topic=globalization'
  const userEssay = Array.from({ length: 12 }, () => essay).join(' ')
  await page.goto(origin + route, { waitUntil: 'domcontentloaded' })
  await page.getByRole('textbox', { name: 'task2 writing editor' }).fill(userEssay, { timeout: 25_000 })
  const graded = page.waitForResponse(origin + '/api/ai/evaluate', { timeout: 30_000 })
  await page.getByRole('button', { name: '提交作文', exact: true }).click()
  const response = await graded
  const body = await response.json()
  const posted = response.request().postDataJSON()
  const draft = await api(learner, '/api/user/writing-drafts?id=' + encodeURIComponent(posted.draftId))
  const actual = { http: response.status(), attemptId: body.attemptId, draftRead: draft.status,
    questionMatches: draft.body?.draft?.draftData?.task?.questionId === posted.questionId,
    essayPreserved: draft.body?.draft?.draftData?.task?.essay === userEssay }
  await record('Real browser submit preserves cloud draft after grading failure',
    { route, draftId: posted.draftId, questionId: posted.questionId, essayCharacters: userEssay.length }, actual)
  assert.equal(response.status(), 503)
  assert.match(body.attemptId ?? '', /^[a-f0-9-]{36}$/)
  assert.ok(posted.draftId && posted.questionId)
  assert.equal(draft.status, 200)
  assert.ok(actual.questionMatches && actual.essayPreserved)
}

async function verifyPartialMock(learner, evidencePath) {
  const prior = JSON.parse(await readFile(evidencePath, 'utf8'))
  const failure = prior.checks.find(item => item.test === 'A fully failed mock persists both Task submissions')
  const actual = await api(learner, '/api/ai/evaluate', failure.input)
  const result = actual.body?.results?.map(item => ({
    attemptId: item.attemptId, report: Boolean(item.evaluation), message: item.message
  }))
  await record('Partially recovered mock replays graded Task 1 and retries only Task 2',
    { originalAttemptIds: failure.actual[0].attemptIds }, { status: actual.status, results: result })
  assert.equal(actual.status, 200)
  assert.deepEqual(result?.map(item => item.attemptId), failure.actual[0].attemptIds)
  assert.deepEqual(result?.map(item => item.report), [true, false])
}

try {
  const [learner, other, guest] = await Promise.all([session(), session(), session()])

  const [signedIn, signedInOther] = await Promise.all([login(learner, accounts[0]), login(other, accounts[1])])
  await record('Hosted Supabase Auth', { accountCount: 2 }, [signedIn.status, signedInOther.status])
  assert.equal(signedIn.status, 200)
  assert.equal(signedInOther.status, 200)

  if (process.env.IELTS_CLOSURE_REPLAY_EVIDENCE) {
    await verifyReportRecovery(learner, other, process.env.IELTS_CLOSURE_REPLAY_EVIDENCE)
  } else if (process.env.IELTS_CLOSURE_REPLAY_MOCK) {
    await verifyPartialMock(learner, process.env.IELTS_CLOSURE_REPLAY_MOCK)
  } else if (process.env.IELTS_CLOSURE_BROWSER === 'true') {
    await verifyBrowserSubmission(learner)
  } else if (process.env.IELTS_CLOSURE_BACKFILL === 'true') {
    await verifyHistoricalBackfill(guest, accounts[1].id)
  } else {
    const consent = await api(other, '/api/user/privacy-consents', { consentType: 'cross_border_transfer', confirmed: true })
    assert.equal(consent.status, 200)
    const topic = process.env.IELTS_CLOSURE_TOPIC || 'teenagers'
    const selected = { taskType: 'task2', selection: { task2EssayType: 'advantages_disadvantages', task2Topic: topic } }
    const anonymous = await api(guest, '/api/ai/generate-prompt', selected)
    assert.equal(anonymous.status, 401)
    await record('Anonymous draw denied', selected, compact(anonymous))

    const draw = await api(learner, '/api/ai/generate-prompt', selected)
    await record('Hosted built-in fallback received via server', selected, compact(draw))
    assert.equal(draw.status, 200)
    const question = draw.body.question
    assert.equal(question.taskType, 'task2')
    const draftId = 'closure-single-' + randomUUID()
    const payload = submission(question, draftId, essay)
    const rejected = await api(learner, '/api/ai/evaluate', { ...payload, essay: 'a '.repeat(45) })
    await record('Unassessable submission rejected', { essay: 'a '.repeat(45), questionId: question.id }, compact(rejected))
    assert.equal(rejected.status, 422)
    assert.ok(!rejected.body?.attemptId)

    const first = await api(learner, '/api/ai/evaluate', payload)
    const concurrent = await Promise.all([api(learner, '/api/ai/evaluate', payload), api(learner, '/api/ai/evaluate', payload)])
    await record('Offline-provider failure and concurrent retry', payload, [first, ...concurrent].map(compact))
    assert.ok(first.status >= 500)
    assert.match(first.body?.attemptId ?? '', /^[a-f0-9-]{36}$/)
    assert.ok(concurrent.every(item => item.body?.attemptId === first.body.attemptId && (item.status === 409 || item.status >= 500)))

    const repeat = await api(learner, '/api/ai/generate-prompt', selected)
    const otherDraw = await api(other, '/api/ai/generate-prompt', selected)
    await record('Permanent exclusion is per account', selected, { originalLearner: compact(repeat), otherLearner: compact(otherDraw) })
    assert.notEqual(repeat.body?.canonicalQuestionId, draw.body.canonicalQuestionId)
    assert.equal(otherDraw.status, 200)
    assert.equal(otherDraw.body.canonicalQuestionId, draw.body.canonicalQuestionId)

    const mockSelection = { tasks: [
      { taskType: 'task1', selection: { task1ChartType: 'line_chart' } },
      { taskType: 'task2', selection: { task2EssayType: 'two_part', task2Topic: process.env.IELTS_CLOSURE_MOCK_TOPIC || 'government' } }
    ] }
    const mockDraw = await api(learner, '/api/ai/generate-prompt', mockSelection)
    await record('Hosted mock allocation', mockSelection, { status: mockDraw.status, questions: mockDraw.body?.results?.map(item => ({
      id: item.question?.id, canonicalId: item.canonicalQuestionId, type: item.question?.questionType, message: item.message
    })) })
    assert.equal(mockDraw.status, 200)
    assert.ok(mockDraw.body.results.every(item => item.question))
    const mockDraftId = 'closure-mock-' + randomUUID()
    const mock = { tasks: mockDraw.body.results.map(({ question: item }) => submission(item, mockDraftId, essay + ' This is a mock task.')) }
    const mockFailed = await api(learner, '/api/ai/evaluate', mock)
    const mockRetry = await api(learner, '/api/ai/evaluate', mock)
    await record('A fully failed mock persists both Task submissions', mock, [compact(mockFailed), compact(mockRetry)])
    assert.equal(mockFailed.body?.attemptIds?.length, 2)
    assert.notEqual(...mockFailed.body.attemptIds)
    assert.deepEqual(mockRetry.body?.attemptIds, mockFailed.body.attemptIds)

    const planInput = { target: 7, examDate: null, minutes: 45, days: [1, 3, 5], timezone: 'Asia/Shanghai' }
    const plan = await api(learner, '/api/study-plan/adaptive', planInput)
    const overview = await api(learner, '/api/study-plan/adaptive?timezone=Asia%2FShanghai')
    const serializedPlan = JSON.stringify(overview.body)
    await record('Adaptive plan and completion exclusion', planInput, { save: plan.status, overview: overview.status,
      selectedCompletedQuestionPresent: serializedPlan.includes(draw.body.canonicalQuestionId) })
    assert.equal(plan.status, 200)
    assert.equal(overview.status, 200)
    assert.ok(!serializedPlan.includes(draw.body.canonicalQuestionId))

    const page = await learner.newPage()
    const requests = []
    page.on('response', response => {
      if (response.url() === origin + '/api/ai/generate-prompt') requests.push(response.status())
    })
    const browserInput = '/write/task2?task2EssayType=problem_solution&task2Topic=health'
    const navigate = await page.goto(origin + browserInput, { waitUntil: 'domcontentloaded' })
    await page.locator('textarea').first().waitFor({ state: 'visible', timeout: 25_000 })
    await record('Real browser writing route requests server question', browserInput, { document: navigate?.status(), draw: requests })
    assert.ok(requests.includes(200))
  }
} finally {
  await write()
  await browser.close()
}
