import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

const dateOffset = (date, delta) => {
  const day = new Date(date + 'T12:00:00.000Z')
  day.setUTCDate(day.getUTCDate() + delta)
  return day.toISOString().slice(0,10)
}
const recordId = '00000000-0000-4000-8000-000000000075'
const attemptId = '00000000-0000-4000-8000-000000000076'

export function adaptiveFixture(actor) {
  let profile = null
  let state = null
  let tasks = []
  let revision = 0
  let taskStamp = null
  let commits = 0
  let sameAttempt = null
  let attempt = null
  let failed = false
  const drafts = new Map()
  const version = 'adaptive-writing-v2'
  const dbTask = (item) => ({
    id: item.id, scheduled_date: item.date, task_type: item.task, title: item.title,
    estimated_minutes: item.minutes, status: item.status, completed_at: item.completedAt,
    writing_record_id: item.recordId, adaptive_attempt_id: item.attemptId, adaptive_version: version,
    training_reason: item.reason, question_id: item.questionId, is_locked: item.locked, study_plans: { status: 'active' }
  })
  return {
    get commits() { return commits },
    get tasks() { return tasks },
    setFail(value) { failed = value; revision++ },
    async handle(resource, request, url, send) {
      const managed = ['rpc/adaptive_learning_context','rpc/adaptive_learning_library','rpc/commit_adaptive_learning','rpc/adaptive_learning_task',
        'rpc/claim_writing_drill','rpc/finish_writing_drill']
      const requestedDraft = url.searchParams.get('id')?.slice(3)
      if (resource === 'writing_drafts' && requestedDraft?.startsWith('draft-plan-')) {
        send(drafts.get(requestedDraft) ?? null)
        return true
      }
      if (['rpc/sync_writing_draft', 'rpc/create_writing_draft', 'rpc/update_writing_draft'].includes(resource)) {
        const chunks = []
        for await (const chunk of request) chunks.push(chunk)
        const data = JSON.parse(Buffer.concat(chunks))
        const at = new Date().toISOString()
        drafts.set(data.p_id, { id: data.p_id, task_type: data.p_task_type, draft_data: data.p_draft_data, created_at: at, updated_at: at })
        send({ id: data.p_id, updatedAt: at })
        return true
      }
      if (resource === 'drill_attempts' && attempt && url.searchParams.get('id') === 'eq.' + attemptId) {
        assert.equal(url.searchParams.get('user_id'), 'eq.' + actor)
        send(attempt)
        return true
      }
      if (resource === 'study_plan_tasks' && url.searchParams.get('select')?.includes('study_plans!inner')) {
        assert.equal(url.searchParams.get('user_id'), 'eq.' + actor)
        const filter = url.searchParams.get('status')
        const periods = url.searchParams.getAll('scheduled_date')
        send(tasks.filter((task) => filter ? task.status === filter.slice(3) :
          periods.every((condition) => condition.startsWith('gte.') ? task.date >= condition.slice(4) : task.date <= condition.slice(4))).map(dbTask))
        return true
      }
      if (!managed.includes(resource)) return false
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks))
      assert.equal(body.p_user, actor)
      if (resource === 'rpc/claim_writing_drill') {
        attempt.answer = body.p_answer
        send({ status: 'claimed', lease: randomUUID() })
      } else if (resource === 'rpc/finish_writing_drill') {
        const item = tasks.find(({ id }) => id === sameAttempt)
        attempt.result = body.p_result
        item.status = 'completed'
        item.completedAt = new Date().toISOString()
        revision++
        sameAttempt = null
        send(attempt.result)
      } else if (resource === 'rpc/adaptive_learning_context') {
        const { p_day: day } = body
        const versioned = [2, 4, 18, 20].flatMap((delta, index) => ['task1','task2'].map((task) => {
          const at = dateOffset(day, -delta) + 'T12:00:00Z'
          return { id: recordId.slice(0, -3) + (100 + index * 2 + Number(task === 'task2')), task, at, availableAt: at,
            raw: Array(4).fill((task === 'task1' ? 5 : 6) + (delta < 14 ? 1 : 0)), cohort: 'fixture',
            algorithm: 'raw', promptVersion: 'rubric', model: 'v1', type: task === 'task1' ? 'line_chart' : 'two_part', mock: false }
        }))
        send({ profile, state, versioned, legacy: [], defaultPrior: .5,
          skills: [{ skill_id: 'lang_verb_form', p: .25, confidence: .7, prior: .5, coverage: {}, status: 'weak' }],
          revision, taskStamp, tasks, recentDrills: [],
          reviews: [{ pattern: 'present_perfect_past_participle', skill: 'lang_verb_form', task: 'task2',
            due: dateOffset(day, -4) + 'T12:00:00Z', interval: 1, lapses: 2 }] })
      } else if (resource === 'rpc/adaptive_learning_library') {
        if (failed) send({ code: 'FIXTURE_UNAVAILABLE' }, 503)
        else send({ public: [], ai: [], private: [] })
      } else if (resource === 'rpc/adaptive_learning_task') {
        const item = tasks.find(({ id }) => id === body.p_id)
        if (!item) send({ status: 'missing' })
        else if (!['pending','in_progress'].includes(item.status)) send({ status: 'closed' })
        else if (body.p_action === 'skip') {
          item.status = 'skipped'
          revision++
          send({ status: 'ok' })
        } else if (body.p_action === 'drill') {
          item.status = 'in_progress'
          item.attemptId = attemptId
          sameAttempt = item.id
          attempt = { id: attemptId, drill_id: item.drill.id, hinted: false, pattern_id: item.reason.review, answer: null,
            result: null, drill_questions: { content: item.drill } }
          revision++
          send({ status: 'ok', attemptId })
        } else {
          item.status = 'in_progress'
          item.locked = true
          revision++
          send({ status: 'ok', assignments: item.assignments })
        }
      } else {
        assert.equal(body.p_version, version)
        assert.equal(body.p_expected, revision)
        assert.ok(body.p_tasks.length)
        assert.ok(body.p_snapshot.target.requested.score >= body.p_settings.target - 1e-9)
        const byDay = new Map()
        for (const task of body.p_tasks) {
          assert.ok(task.date >= body.p_from && task.date <= body.p_through)
          byDay.set(task.date, (byDay.get(task.date) ?? 0) + task.minutes)
          assert.ok(byDay.get(task.date) <= body.p_settings.minutes)
        }
        taskStamp = new Date().toISOString()
        profile = { overall_target: body.p_settings.target, exam_date: body.p_settings.examDate,
          minutes_per_session: body.p_settings.minutes, preferred_days: body.p_settings.days, timezone: body.p_settings.timezone, updated_at: taskStamp }
        state = { version, applied_revision: revision, calculated_day: body.p_day, snapshot: body.p_snapshot }
        tasks = [...tasks.filter((task) => task.date < body.p_from || task.status !== 'pending'), ...body.p_tasks.map((item) =>
          ({ ...item, id: randomUUID(), status: 'pending', version, locked: false }))]
        if (sameAttempt) assert.ok(tasks.some((task) => task.id === sameAttempt && task.status === 'in_progress'))
        commits++
        send(true)
      }
      return true
    }
  }
}

export async function verifyModule07({ browser, appOrigin, cookie, output, adaptive }) {
  const errors = []
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 960 }, timezoneId: 'America/Los_Angeles' })
  await desktop.addCookies([{ name: 'sb-127-auth-token', value: cookie, url: appOrigin }])
  const page = await desktop.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(appOrigin + '/study-plan')
  const open = page.getByRole('button', { name: '设置学习目标' })
  await open.click()
  const dialog = page.getByRole('dialog', { name: '目标设置' })
  await dialog.waitFor()
  assert.equal(await dialog.evaluate((el) => el.contains(document.activeElement)), true)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await open.evaluate((el) => document.activeElement === el), true)
  await open.click()
  await dialog.getByLabel('Writing 目标分').selectOption('7')
  await dialog.getByLabel('每天学习时间（分钟）').fill('45')
  for (const checkbox of await dialog.getByRole('checkbox').all()) await checkbox.check()
  await dialog.getByRole('button', { name: '保存设置' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: '目标设置', exact: true }).waitFor()
  const current = page.locator('button[aria-current=date]')
  assert.equal(await current.count(), 1)
  const pressed = page.locator('button[aria-pressed=true][aria-current=date]')
  assert.equal(await pressed.count(), 1)
  const panel = page.getByRole('region', { name: /年.*月.*日/ })
  await panel.getByText('到期复习', { exact: false }).first().waitFor()
  await page.screenshot({ path: join(output, 'adaptive-plan-desktop.png'), fullPage: true })
  const title = await page.getByRole('table', { name: /学习日历/ }).locator('caption').textContent()
  await page.getByRole('button', { name: '下个月' }).click()
  await page.waitForFunction((initial) => document.querySelector('table caption')?.textContent !== initial, title)
  await page.getByRole('button', { name: '今天', exact: true }).click()
  await current.waitFor()
  assert.equal(await page.getByRole('table', { name: /学习日历/ }).locator('caption').textContent(), title)
  assert.ok(adaptive.commits >= 1)
  adaptive.setFail(true)
  await page.reload()
  await page.getByText('已显示上一份有效规划。', { exact: false }).waitFor()
  assert.ok(adaptive.tasks.length > 0)
  adaptive.setFail(false)
  await page.getByRole('button', { name: '重试更新' }).click()
  await page.getByText('已显示上一份有效规划。', { exact: false }).waitFor({ state: 'hidden' })
  const review = panel.getByRole('listitem').filter({ hasText: '到期复习' })
  await review.getByRole('button', { name: '开始' }).click()
  await page.waitForURL('**/study-plan/errors/skills?attempt=' + attemptId)
  await page.getByRole('heading', { name: '时态与动词形式' }).waitFor()
  const answer = page.locator('form [name="answer"]').first()
  if (await answer.getAttribute('type') === 'radio') await answer.check()
  else await answer.fill('incorrect')
  await page.getByRole('button', { name: '提交首次作答' }).click()
  await page.getByText(/这题需要再练习|正确|部分正确/).first().waitFor()
  await page.goto(appOrigin + '/study-plan')
  await page.getByRole('button', { name: /查看已完成任务/ }).click()
  await page.getByRole('link', { name: '查看作答' }).waitFor()
  const writeLink = page.getByRole('link', { name: '开始', exact: true }).first()
  const writeUrl = await writeLink.getAttribute('href')
  const taskLink = new URL(writeUrl, appOrigin)
  const taskId = taskLink.searchParams.get('studyPlanTaskId')
  assert.equal(taskLink.searchParams.get('draft'), 'draft-plan-' + taskId)
  const writingMode = taskLink.pathname.endsWith('task1') ? 'task1' : 'task2'
  await writeLink.click()
  await page.waitForURL(/\/write\//)
  const editor = page.getByRole('textbox', { name: writingMode + ' writing editor' })
  await editor.waitFor()
  const draftSaved = page.waitForResponse((response) => response.url().includes('/api/user/writing-drafts') &&
    ['PUT','PATCH'].includes(response.request().method()) && response.ok())
  await editor.fill('The adaptive draft stays attached to its original writing task.')
  await draftSaved
  await page.goto(appOrigin + '/study-plan')
  await page.getByRole('link', { name: '继续', exact: true }).first().click()
  await editor.waitFor()
  assert.equal(await editor.inputValue(), 'The adaptive draft stays attached to its original writing task.')
  await page.goto(appOrigin + '/analytics')
  await page.getByRole('heading', { name: '近 14 天成绩变化' }).waitFor()
  const range = page.getByLabel('统计范围')
  assert.equal(await range.inputValue(), '14')
  assert.ok(await page.getByText('+1.00', { exact: true }).count() >= 2)
  await range.selectOption('7')
  await page.getByRole('heading', { name: '近 7 天写作趋势与题型' }).waitFor()
  const skill = page.getByRole('region', { name: '优先训练的能力' }).getByRole('link', { name: '练习', exact: true }).first()
  await skill.click()
  await page.waitForURL(/skills\?skill=/)
  const target = new URL(page.url()).hash
  await page.locator(target).waitFor()
  await desktop.close()

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    timezoneId: 'America/Los_Angeles' })
  await mobile.addCookies([{ name: 'sb-127-auth-token', value: cookie, url: appOrigin }])
  const narrow = await mobile.newPage()
  narrow.on('pageerror', (error) => errors.push(error.message))
  await narrow.goto(appOrigin + '/study-plan')
  const calendar = narrow.getByRole('table', { name: /学习日历/ })
  await calendar.waitFor()
  assert.equal(await calendar.getByRole('columnheader').count(), 7)
  const width = await narrow.locator('main').evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }))
  assert.ok(width.scroll <= width.client + 1, JSON.stringify(width))
  const table = await calendar.boundingBox()
  const detail = await narrow.getByRole('region', { name: /年.*月.*日/ }).boundingBox()
  assert.ok(detail.y > table.y + table.height)
  await narrow.screenshot({ path: join(output, 'adaptive-plan-mobile.png'), fullPage: true })
  await narrow.goto(appOrigin + '/analytics')
  await narrow.getByRole('heading', { name: '近 14 天成绩变化' }).waitFor()
  await narrow.screenshot({ path: join(output, 'adaptive-analysis-mobile.png'), fullPage: true })
  await mobile.close()
  assert.deepEqual(errors, [])
  return { desktop: true, mobile: true, persisted: adaptive.commits, previousPlanOnFailure: true, writingDraftResumed: true, errors }
}
