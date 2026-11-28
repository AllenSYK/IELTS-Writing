import assert from 'node:assert/strict'

const uploadText = 'Many cities invest in public transport. To what extent do you agree with this policy?'
const pastPaper = {
  id: '00000000-0000-4000-8000-000000000049', status: 'published', taskType: 'task2', title: 'Transport recall fixture',
  summary: 'Public transport and housing', sourceType: 'exam_recall', frequencyLevel: 'normal', completeness: 'complete',
  examDate: null, createdAt: '2026-11-28T10:00:00Z', topics: ['transport'], primaryTopic: 'transport',
  occurrences: [{
    examDate: '2025-03-01', examYear: 2025, examSession: 'morning', examMode: 'computer', examRegion: 'Bristol',
    sources: [{ sourceUrl: 'https://example.invalid/recall', sourceDate: '2025-03-07', sourceType: 'exam_recall', reliability: 'single_report' }]
  }]
}

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==', 'base64')
const imagePrompt = 'The pie chart shows the proportion of commuters using three forms of transport.'
const intakePaper = {
  taskType: 'task2', title: 'Transport policy import', questionText: uploadText, task2QuestionType: 'agree_disagree',
  topics: ['transport'], sourceType: 'exam_recall', sourceUrl: 'https://example.invalid/import', sourceDate: '2025-04-06',
  examDate: '2025-04-04', rights: 'license', rightsEvidence: 'Written authorization for fictional test data'
}
const imageId = '00000000-0000-4000-8000-000000000045'
const batchId = '00000000-0000-4000-8000-000000000046'

export function questionBankFixture(fixtures, userId) {
  const uploads = new Map()
  const draws = []
  const filters = []
  const approvals = []
  let batch
  let lines = []
  const question = fixtures.find(({ renderer }) => renderer === 'process').question
  const writingTask2 = {
    id: 'module04-fixture-task2', title: 'Transport practice', promptLead: uploadText, promptDetail: '',
    taskType: 'task2', questionType: 'outweigh', topic: 'transport', durationMinutes: 40, wordTarget: 250,
    generatedSource: 'ai'
  }
  async function body(request) {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    return JSON.parse(Buffer.concat(chunks))
  }
  async function handle(resource, request, url, send, row) {
    if (resource === 'past_paper_questions') return send([]), true
    if (resource === 'question_upload_candidates') return send([]), true
    if (resource === 'question_bank_batches') {
      if (url.searchParams.has('id')) row(batch)
      else send(batch ? [batch] : [])
      return true
    }
    if (resource === 'question_bank_lines') return send(lines), true
    if (resource === 'rpc/create_question_bank_preview') {
      const input = await body(request)
      batch = { id: batchId, filename: input.p_filename, state: 'preview', adapter: input.p_adapter }
      lines = input.p_lines.map((item) => ({
        row_no: item.row, canonical: item.question, issues: item.issues, duplicates: item.duplicates,
        state: item.issues.length ? 'blocked' : 'ready', question_id: null, message: null
      }))
      return send(batchId), true
    }
    if (['rpc/apply_question_bank_batch', 'rpc/roll_back_question_bank_batch', 'rpc/restore_question_bank_batch'].includes(resource)) {
      const input = await body(request)
      assert.equal(input.p_batch, batchId)
      if (resource === 'rpc/apply_question_bank_batch') {
        lines[0] = { ...lines[0], state: 'created', question_id: pastPaper.id, message: '已收录新题。' }
      }
      batch.state = resource.includes('roll_back') ? 'rolled_back' : 'committed'
      return send(true), true
    }

    if (resource === 'privacy_consents') return send([]), true
    if (resource === 'rpc/question_bank_years') return send([2025]), true
    if (resource === 'rpc/browse_question_bank') {
      filters.push((await body(request)).p_filters)
      send({ items: [pastPaper], total: 1 })
      return true
    }
    if (resource === 'rpc/draw_ai_writing_question') {
      const input = await body(request)
      draws.push(input)
      send(input.p_task_type === 'task1' ? { ...question, generatedSource: 'ai' } : writingTask2)
      return true
    }
    if (resource === 'rpc/confirm_question_upload') {
      const input = await body(request)
      const stored = uploads.get(input.p_upload)
      if (!stored || stored.user_id !== input.p_user) return send(false), true
      Object.assign(stored, { status: 'confirmed', confirmed_question: input.p_question })
      approvals.push(input)
      return send(true), true
    }
    if (resource !== 'writing_task_uploads') return false
    if (request.method === 'POST') {
      const input = await body(request)
      uploads.set(input.id, { ...input, expires_at: '2099-01-01T00:00:00Z' })
      return send(null, 201), true
    }
    if (request.method === 'HEAD') return send([]), true
    const id = url.searchParams.get('id')?.slice(3)
    const requestId = url.searchParams.get('request_id')?.slice(3)
    if (id) return row(uploads.get(id)), true
    if (requestId) return row([...uploads.values()].find((upload) => upload.request_id === requestId)), true
    return send([]), true
  }
  function prepareImage() {
    const preview = {
      taskType: 'task1_academic', questionText: imagePrompt, minimumWords: 150, suggestedMinutes: 20, parseStatus: 'complete',
      uncertainties: [], visuals: [{ kind: 'pie', title: 'Commuting', unit: '%', slices: [
        { label: 'Bus', value: 60 }, { label: 'Rail', value: 25 }, { label: 'Walk', value: 15 }
      ] }],
      sourceImagePath: `/api/user/uploaded-writing-tasks/${imageId}/image`
    }
    uploads.set(imageId, { id: imageId, user_id: userId, storage_path: 'fixture/image.png',
      status: 'parsed', task_type: 'task1', parse_result: preview })
    return { customTaskId: imageId, success: true, preview }
  }
  return { handle, draws, filters, approvals, prepareImage }
}

export async function verifyModule04({ browser, appOrigin, cookie, adminCookie, fixture }) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await context.addCookies([{ name: 'sb-127-auth-token', value: cookie, url: appOrigin }])
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const report = {}
  try {
    await page.goto(appOrigin + '/practice')
    const start = page.getByRole('button', { name: '开始练习' })
    await start.waitFor()
    const configure = async (name) => page.getByRole('radio', { name, exact: true }).locator('..').click()
    await configure('完整模考')
    await configure('流程图')
    await configure('生命周期')
    await page.getByText('更多题型', { exact: true }).click()
    await configure('优点是否大于缺点')
    await page.getByText('更多主题', { exact: true }).click()
    await configure('交通')
    await configure('Task 2')
    await configure('Task 1')
    assert.equal(await page.getByRole('radio', { name: '生命周期' }).isChecked(), true)
    await configure('完整模考')
    assert.equal(await page.getByRole('radio', { name: '交通' }).isChecked(), true)
    assert.equal(await page.getByRole('radio', { name: '优点是否大于缺点' }).isChecked(), true)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await start.click()
    await page.getByRole('dialog').getByText('Task 1 · 流程图 · 生命周期', { exact: true }).waitFor()
    const mockRequest = page.waitForRequest((request) => request.url().endsWith('/api/ai/generate-prompt') && request.method() === 'POST')
    await page.getByRole('link', { name: '确认开始' }).click()
    await page.waitForURL('**/write/mock?**')
    const payload = (await mockRequest).postDataJSON()
    assert.equal(payload.tasks[0].selection.task1Subtype, 'life_cycle')
    assert.equal(payload.tasks[1].selection.task2EssayType, 'outweigh')
    assert.equal(payload.tasks[1].selection.task2Topic, 'transport')
    await page.getByRole('textbox', { name: 'task1 writing editor' }).waitFor()
    await page.getByRole('tab', { name: 'Task 2' }).click()
    const mockEditor = page.getByRole('textbox', { name: 'task2 writing editor' })
    await mockEditor.fill('This mock draft is preserved.')
    assert.match(await page.locator('.exam-timer').innerText(), /59:|60:/)
    assert.ok(fixture.draws.some((draw) => draw.p_question_type === 'process' && draw.p_selection_tag === 'life_cycle'))
    assert.ok(fixture.draws.some((draw) => draw.p_question_type === 'outweigh' && draw.p_selection_tag === 'transport'))
    const random = await context.request.post(appOrigin + '/api/ai/generate-prompt', {
      data: { taskType: 'task2', selection: { task2EssayType: 'random', task2Topic: 'random' } }
    })
    assert.equal(random.status(), 200)
    assert.ok(fixture.draws.at(-1).p_question_type && fixture.draws.at(-1).p_selection_tag)
    report.mock = { independentParameters: true, backendDraw: true, randomResolved: true, editor: true, clock: true, mobile: true }

    await page.goto(appOrigin + '/practice')
    await page.getByRole('link', { name: '上传题目' }).click()
    await page.waitForURL('**/practice/upload')
    await page.getByRole('radio', { name: '粘贴文字' }).check()
    await page.getByRole('textbox', { name: '题目正文' }).fill(uploadText)
    await page.getByRole('button', { name: '校验题目' }).click()
    await page.getByRole('heading', { name: '核对题目 · Task 2' }).waitFor()
    assert.equal(new URL(page.url()).pathname, '/practice/upload')
    await page.getByRole('button', { name: '确认并开始写作' }).click()
    await page.waitForURL('**/write/task2?customTask=*')
    await page.getByRole('textbox', { name: 'task2 writing editor' }).waitFor()
    await page.getByText(uploadText, { exact: true }).waitFor()
    assert.equal(fixture.approvals.at(-1).p_features, null)
    report.text = { confirmationRequired: true, directPersonalPractice: true, noPublicOptIn: true }

    await page.goto(appOrigin + '/practice/upload')
    await page.locator('input[type=file]').setInputFiles({ name: 'prompt.txt', mimeType: 'text/plain', buffer: Buffer.from(uploadText) })
    await page.getByRole('button', { name: '校验题目' }).click()
    await page.getByRole('heading', { name: '核对题目 · Task 2' }).waitFor()
    await page.getByText('申请公开收录（可选）', { exact: true }).click()
    await page.getByRole('checkbox', { name: /我有权授权/ }).check()
    await page.getByRole('textbox', { name: '来源网址' }).fill('https://example.invalid/user-report')
    await page.getByRole('button', { name: '确认并开始写作' }).click()
    await page.waitForURL('**/write/task2?customTask=*')
    assert.equal(fixture.approvals.at(-1).p_source_url, 'https://example.invalid/user-report')
    assert.equal(fixture.approvals.at(-1).p_features.vector.version, 1)
    report.textFile = { preview: true, authorization: true, featureSaved: true }

    await page.route('**/api/ai/parse-uploaded-writing-task', (route) => route.fulfill({ json: fixture.prepareImage() }))
    await page.route(`**/api/user/uploaded-writing-tasks/${imageId}/image`, (route) => route.fulfill({ contentType: 'image/png', body: png }))
    await page.goto(appOrigin + '/practice/upload')
    await page.locator('input[type=file]').setInputFiles({ name: 'graph.png', mimeType: 'image/png', buffer: png })
    await page.getByRole('button', { name: '识别题目' }).click()
    await page.getByRole('heading', { name: '核对题目 · Academic Task 1' }).waitFor()
    await page.getByText('核对已识别图表 · 饼图', { exact: true }).click()
    await page.locator('[data-renderer="pie"] svg').first().waitFor()
    await page.getByRole('button', { name: '确认并开始写作' }).click()
    await page.waitForURL('**/write/task1?customTask=*')
    await page.locator('[data-renderer="pie"] svg').first().waitFor()
    report.image = { recognitionFixture: true, originalImagePreview: true, chartPreview: true, chartInEditor: true }

    await page.goto(appOrigin + '/ielts/past-papers')
    await page.getByRole('heading', { name: pastPaper.title }).waitFor()
    await page.getByText('1 条考试出现记录').click()
    await page.getByText('2025-03-01', { exact: true }).waitFor()
    await page.getByText('2025-03-07', { exact: true }).waitFor()
    await page.getByRole('button', { name: '展开高级筛选' }).click()
    await page.getByRole('textbox', { name: '考试地区' }).fill('Bristol')
    await page.waitForResponse((response) => response.url().includes('region=Bristol'))
    assert.equal(fixture.filters.at(-1).region, 'Bristol')
    assert.equal((await context.request.get(appOrigin + '/api/admin/past-papers/intake')).status(), 403)
    report.browse = { sourceAndExamDates: true, regionFilter: true, adminApiDenied: true }
    assert.deepEqual(errors, [])

    await context.addCookies([{ name: 'sb-127-auth-token', value: adminCookie, url: appOrigin }])
    await page.goto(appOrigin + '/admin/past-papers/intake')
    await page.getByRole('heading', { name: '题库导入与审核' }).waitFor()
    await page.locator('input[type=file]').setInputFiles({
      name: 'intake.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify([intakePaper]))
    })
    await page.getByRole('button', { name: '生成导入预览' }).click()
    await page.getByText('第 1 行 · Transport policy import · 可收录', { exact: true }).waitFor()
    await page.getByRole('checkbox', { name: '批准第 1 行' }).check()
    await page.getByRole('button', { name: '审核通过并收录 1 条' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '确认', exact: true }).click()
    await page.getByText('第 1 行 · Transport policy import · 已收录', { exact: true }).waitFor()
    await page.getByRole('button', { name: '回滚批次' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '确认', exact: true }).click()
    await page.getByRole('button', { name: '恢复批次' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '确认', exact: true }).click()
    await page.getByRole('button', { name: '回滚批次' }).waitFor()
    report.admin = { realRoutes: true, filePreview: true, approval: true, rollback: true, restore: true }
    assert.deepEqual(errors, [])
    return report
  } finally {
    await context.close()
  }
}
