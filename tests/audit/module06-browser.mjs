import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const due = new Date(Date.now() - 86_400_000).toISOString()
const pattern = 'present_perfect_past_participle'
const skill = 'lang_verb_form'
const occurrence = {
  id: 1, source_prompt: 'Assess the effects of technology.', paragraph: 1, source_start: 11, source_end: 20,
  original: 'has bring', correction: 'has brought', explanation: '完成时使用过去分词。', occurred_at: due
}

export function writingSkillsFixture(actor, admin, recordId) {
  const attempts = new Map()
  const features = new Map()
  const paper = {
    id: '00000000-0000-4000-8000-000000000067', title: 'Two-part transport fixture',
    task_type: 'task2', task2_question_type: 'two_part', source_type: 'curated', topics: ['transport'],
    question_text: 'Why do people drive to work? What can cities do to reduce car use?',
    updated_at: '2026-11-28T00:00:00+00:00', difficulty: 'medium'
  }
  let parameters = { version: 1, p0: .5, guess: .1, slip: .12, learn: .08, half_life_days: 60 }
  return {
    async handle(resource, request, url, send, row) {
      if (!['rpc/read_writing_skills', 'rpc/read_writing_error_groups', 'rpc/recommend_writing_questions',
        'rpc/open_writing_drill', 'rpc/hint_writing_drill', 'rpc/claim_writing_drill',
        'rpc/finish_writing_drill', 'drill_attempts', 'active_skill_errors',
        'past_paper_questions', 'question_features', 'skill_parameter_versions'].includes(resource)) return false
      let body
      if (request.method === 'POST' || request.method === 'PATCH') {
        const buffers = []
        for await (const chunk of request) buffers.push(chunk)
        body = JSON.parse(Buffer.concat(buffers))
      }
      if (resource === 'past_paper_questions') {
        if (url.searchParams.has('id')) row({ updated_at: paper.updated_at })
        else send([paper])
        return true
      }
      if (resource === 'skill_parameter_versions') {
        if (body) {
          assert.equal(body.created_by, admin)
          parameters = { ...body, version: parameters.version + 1 }
        }
        row(parameters)
        return true
      }
      if (resource === 'question_features') {
        if (request.method === 'POST') {
          for (const value of body) {
            assert.equal(value.question_id, paper.id)
            assert.equal(Object.keys(value.vector).length, 31)
            assert.equal(value.vector.t2_multi_question, 1)
            if (!features.has(value.source_hash)) features.set(value.source_hash, { ...value, review_status: 'pending',
              past_paper_questions: { title: paper.title, updated_at: paper.updated_at } })
          }
          send(null)
        } else if (request.method === 'PATCH') {
          const record = features.get(url.searchParams.get('source_hash').slice(3))
          assert.equal(body.reviewed_by, admin)
          assert.equal(url.searchParams.get('source_updated_at'), 'eq.' + paper.updated_at)
          Object.assign(record, body)
          row({ question_id: record.question_id })
        } else {
          const status = url.searchParams.get('review_status').slice(3)
          send([...features.values()].filter((item) => item.review_status === status))
        }
        return true
      }
      if (body) {
        if (resource !== 'rpc/recommend_writing_questions') assert.equal(body.p_user, actor)
        const attempt = attempts.get(body.p_attempt)
        if (resource === 'rpc/read_writing_skills') {
          send([...attempts.values()].some(({ result, content }) => result && content.skill === skill) ? [
            { skill_id: skill, p: .31, status: 'weak', coverage: {}, due_at: due }
          ] : [])
        } else if (resource === 'rpc/read_writing_error_groups') {
          send([{ pattern_id: pattern, skill_id: skill, task_type: 'task2', label: '完成时的过去分词', occurrences: 1, last_seen: due, due_at: due }])
        } else if (resource === 'rpc/recommend_writing_questions') send([])
        else if (resource === 'rpc/open_writing_drill') {
          const content = body.p_question
          const saved = [...attempts.values()].find((attempt) => attempt.drill_id === content.id)
          if (saved) send(saved)
          else {
            const attempt = { id: randomUUID(), drill_id: content.id, pattern_id: body.p_pattern, hinted: false, answer: null, result: null, content }
            attempts.set(attempt.id, attempt)
            send(attempt)
          }
        } else if (resource === 'rpc/hint_writing_drill') {
          attempt.hinted = true
          send(true)
        } else if (resource === 'rpc/claim_writing_drill') {
          attempt.answer ??= body.p_answer
          attempt.lease = randomUUID()
          send({ status: 'claimed', lease: attempt.lease })
        } else if (resource === 'rpc/finish_writing_drill') {
          assert.equal(body.p_lease, attempt.lease)
          attempt.result = body.p_result
          send(attempt.result)
        }
        return true
      }
      if (resource === 'active_skill_errors') send([{ ...occurrence, essay_id: recordId }])
      if (resource === 'drill_attempts') {
        const id = url.searchParams.get('id')?.slice(3)
        assert.equal(url.searchParams.get('user_id'), 'eq.' + actor)
        const attempt = attempts.get(id)
        if (id) row(attempt ? { ...attempt, drill_questions: { content: attempt.content } } : null)
        else {
          const ids = url.searchParams.get('drill_id') ?? ''
          send([...attempts.values()].filter((item) => ids.includes(item.drill_id)))
        }
      }
      return true
    }
  }
}

export async function verifyModule06({ browser, appOrigin, cookie, output, recordId, exerciseAi, adminCookie }) {
  const url = appOrigin + '/study-plan/errors/skills'
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  await context.addCookies([{ name: 'sb-127-auth-token', value: cookie, url: appOrigin }])
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await page.goto(url + '?record=' + recordId)
    await page.getByText('未评估').first().waitFor()
    assert.equal(await page.getByText('未评估').count(), 11)
    const summary = page.locator('summary').filter({ hasText: '完成时的过去分词' })
    await summary.focus()
    await page.keyboard.press('Enter')
    await page.getByText('has bring', { exact: true }).waitFor()
    assert.equal(await page.getByRole('link', { name: '查看原作文和批改' }).getAttribute('href'), '/result?id=' + recordId)
    await page.getByRole('button', { name: '用新题练习' }).click()
    await page.getByRole('heading', { name: '时态与动词形式' }).waitFor()
    await page.getByRole('button', { name: '查看提示' }).click()
    await page.getByText('根据句子的主语、时态和上下文确定目标形式。').waitFor()
    await page.locator('input[name="answer"]').fill('bring')
    await page.getByRole('button', { name: '提交首次作答' }).click()
    await page.getByText('这题需要再练习').waitFor()
    assert.equal(await page.locator('input[name="answer"]').getAttribute('readonly'), '')
    const attemptId = new URL(page.url()).searchParams.get('attempt')
    assert.ok(attemptId)
    const replay = await page.request.post(appOrigin + '/api/study-plan/skills', {
      data: { action: 'submit', id: attemptId, answer: 'brought' }
    })
    const locked = (await replay.json()).session
    assert.equal(locked.answer, 'bring')
    assert.equal(locked.result.score, 0)
    await page.reload()
    await page.getByText('这题需要再练习').waitFor()
    assert.equal(await page.locator('input[name="answer"]').inputValue(), 'bring')
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    assert.equal(wide, false)
    await page.screenshot({ path: output + '/module06-mobile.png' })

    await page.getByRole('button', { name: '退出专项' }).click()
    await page.getByRole('button', { name: '练习 Overview 特征识别' }).click()
    const visual = page.locator('.task1-visual')
    await visual.locator('svg').first().waitFor()
    const prompt = await page.locator('section').filter({ has: page.getByRole('heading', { name: 'Overview 特征识别' }) }).locator('p[lang="en"]').first().innerText()
    await page.getByRole('radio', { name: 'Tokyo' }).check()
    await page.getByRole('button', { name: '提交首次作答' }).click()
    await page.getByText('正确', { exact: true }).waitFor()
    await page.getByRole('button', { name: '下一题' }).click()
    await page.getByText('选择符合图中事实且概括整体特征的 Overview。').waitFor()
    await page.getByText(prompt, { exact: true }).waitFor()
    await page.getByRole('radio', { name: /All series ended above/ }).check()
    await page.getByRole('button', { name: '提交首次作答' }).click()
    await page.getByText('正确', { exact: true }).waitFor()
    await page.getByRole('button', { name: '下一题' }).click()
    await page.getByRole('heading', { name: 'Overview 表达' }).waitFor()
    await page.locator('textarea').waitFor()
    await page.getByText(prompt, { exact: true }).waitFor()
    if (exerciseAi) {
      await page.locator('textarea').fill('All cities grew overall, with Tokyo showing the largest increase.')
      await page.getByRole('button', { name: '提交首次作答' }).click()
      await page.getByText('有效概述整体变化和主要差异。').waitFor()
      assert.equal(await page.locator('textarea').getAttribute('readonly'), '')
    }
    assert.equal((await context.request.get(appOrigin + '/api/admin/past-papers/features')).status(), 403)
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
  const unauthenticated = await browser.newContext()
  try {
    const result = await unauthenticated.request.get(appOrigin + '/api/study-plan/skills')
    assert.equal(result.status(), 401)
  } finally {
    await unauthenticated.close()
  }
  const ops = await browser.newContext({ viewport: { width: 1280, height: 880 } })
  await ops.addCookies([{ name: 'sb-127-auth-token', value: adminCookie, url: appOrigin }])
  const review = await ops.newPage()
  try {
    await review.goto(appOrigin + '/admin/past-papers/features')
    await review.getByRole('heading', { name: '题目特征审核' }).waitFor()
    await review.getByRole('button', { name: '批量计算特征' }).click()
    const item = review.locator('summary').filter({ hasText: 'Two-part transport fixture' })
    await item.click()
    await review.getByRole('button', { name: '通过 Two-part transport fixture', exact: true }).click()
    await review.getByText('已通过特征审核。').waitFor()
    await review.getByLabel('审核状态').selectOption('approved')
    await item.waitFor()
    await review.getByLabel('遗忘半衰期（天）').fill('65')
    await review.getByRole('button', { name: '发布新参数版本' }).click()
    await review.getByText('已发布能力参数版本 2。').waitFor()
    await review.getByRole('heading', { name: '能力参数 · 版本 2' }).waitFor()
  } finally {
    await ops.close()
  }
  return { mobileWidth: 390, keyboardDisclosure: true, noHorizontalOverflow: true, softStart: true,
    hints: true, firstAnswerLockedAcrossReload: true, originalChartOverviewSequence: true, anonymousDenied: true, adminReviewAndParameterPublication: true, loopbackStructuredFeedback: !!exerciseAi }
}
