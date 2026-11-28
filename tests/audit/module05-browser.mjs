import assert from 'node:assert/strict'
import { join } from 'node:path'

export function scoringFixture(record) {
  const original = 'The table compare travel habits across five cities. Overall, rail use was highest in the capital.'
  const word = 'compare'
  const start = original.indexOf(word)
  const annotation = {
    id: 'agreement', start, end: start + word.length, originalText: word, replacement: 'compares',
    category: 'grammar', severity: 'high', scoreCriterion: 'Grammatical Range and Accuracy',
    explanationZh: '主语为单数，动词应使用第三人称单数。', impactOnScore: '影响语法准确性。', suggestion: '检查主谓一致。', skillId: 'grammar'
  }
  const criterion = { score: '6', feedback: '能概括主要趋势。', evidence: ['rail use was highest'], whyNotHigher: '可补充城市之间的详细比较。' }
  const evaluation = {
    ...record.evaluation, summary: '覆盖了主要趋势，详细比较还可加强。 '.repeat(14),
    feedback: [], strengths: ['指出最高值。'], nextSteps: ['增补具体数字和比较。'],
    criteria: { taskAchievement: criterion, coherenceCohesion: criterion, lexicalResource: criterion, grammaticalRangeAccuracy: criterion },
    annotations: [annotation, { ...annotation, id: 'word-choice', category: 'vocabulary', severity: 'low', replacement: 'contrasts' }],
    modelExamples: [{
      targetBand: 7.5, text: 'The reference answer describes the main similarities and contrasts in the five cities.',
      model: 'test-fixture', provider: 'test-fixture'
    }]
  }
  const current = { ...record.record_data, essay: original, originalEssay: original, evaluation }
  return { ...record, updated_at: record.submitted_at, original_essay: original, prompt: current.prompt, evaluation, record_data: current }
}

export async function verifyModule05({ browser, appOrigin, cookie, output, record }) {
  const checks = []
  for (const mobile of [false, true]) {
    const context = await browser.newContext({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      hasTouch: mobile, isMobile: mobile, reducedMotion: 'reduce', locale: 'zh-CN'
    })
    await context.addCookies([{ name: 'sb-127-auth-token', value: cookie, url: appOrigin }])
    const page = await context.newPage()
    const derivativeRequests = []
    page.on('request', (request) => {
      if (request.url().includes('/api/ai/essay-derivative')) derivativeRequests.push(request.postDataJSON())
    })
    await page.goto(appOrigin + '/history')
    await page.getByRole('link', { name: '查看详情' }).first().waitFor()
    const filter = page.getByLabel('题型', { exact: true })
    const questionType = record.record_data.questionType
    await filter.selectOption(questionType)
    const search = page.getByRole('textbox', { name: '搜索历史记录' })
    await search.fill('Audit fixture')
    const link = page.locator('.history-card').filter({ hasText: record.record_data.title }).getByRole('link', { name: '查看详情' }).first()
    await link.click()
    await page.waitForURL('**/result?id=' + record.id)
    await page.locator('[data-writing-overall]').waitFor()
    assert.equal(await page.locator('[data-writing-overall]').textContent(), '6.5')
    await page.locator('.task1-visual svg').first().waitFor()

    const feedback = page.getByRole('button', { name: '查看完整评价' })
    await feedback.click()
    const details = page.getByRole('dialog', { name: '总体评价' })
    await details.waitFor()
    await details.getByText('增补具体数字和比较。').waitFor()
    await page.keyboard.press('Escape')
    await details.waitFor({ state: 'hidden' })
    if (!mobile) assert.ok(await feedback.evaluate((node) => document.activeElement === node))

    await page.getByRole('button', { name: /Task Achievement.*评分详情/ }).click()
    const criterion = page.getByRole('dialog', { name: 'Task Achievement' })
    await criterion.getByText('rail use was highest').waitFor()
    await criterion.getByRole('button', { name: '关闭' }).click()
    const mark = page.locator('button.annotation-mark').first()
    await mark.click()
    const annotation = page.getByRole('dialog', { name: '原文批注' })
    await annotation.waitFor()
    const bounds = await annotation.boundingBox()
    assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= (mobile ? 390 : 1440), JSON.stringify(bounds))
    assert.equal(await page.locator('button.annotation-mark').count(), 1)
    await annotation.getByRole('button', { name: /2.*词汇/ }).click()
    await annotation.getByText('contrasts').waitFor()
    await annotation.getByRole('button', { name: '应用修改' }).click()
    await page.getByText('The table contrasts travel habits', { exact: false }).waitFor()
    await page.getByRole('tab', { name: '原文' }).click()
    assert.equal(await page.locator('.original-essay-text').textContent(), record.original_essay)

    await page.getByRole('tab', { name: '高分范文' }).click()
    const target = page.getByLabel('目标分')
    assert.equal(await target.inputValue(), '8')
    await page.getByRole('button', { name: '生成范文' }).waitFor()
    assert.equal(derivativeRequests.length, 0)
    await target.selectOption('7.5')
    await page.getByText('The reference answer', { exact: false }).waitFor()
    assert.equal(derivativeRequests.length, 0)
    await page.getByRole('link', { name: '返回历史' }).click()
    await page.waitForURL('**/history')
    await filter.waitFor()
    assert.equal(await filter.inputValue(), questionType)
    assert.equal(await search.inputValue(), 'Audit fixture')

    if (!mobile) {
      await page.locator('.history-card').first().getByRole('link', { name: /PDF/ }).click()
      await page.getByRole('button', { name: '打印或保存为 PDF' }).waitFor()
      await page.getByText('逐句批注').waitFor()
      await page.evaluate(() => document.fonts.ready)
      await page.emulateMedia({ media: 'print' })
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const printLayout = await page.locator('.app-route-root').evaluate((root) => ({
        overflow: getComputedStyle(root).overflow,
        height: root.getBoundingClientRect().height,
        bodyOverflow: getComputedStyle(document.body).overflow,
        toast: document.querySelector('.toast-viewport')?.checkVisibility()
      }))
      assert.equal(printLayout.overflow, 'visible')
      assert.equal(printLayout.bodyOverflow, 'visible')
      assert.ok(printLayout.height > 950)
      assert.ok(!printLayout.toast)
      await page.pdf({ path: join(output, 'report.pdf'), preferCSSPageSize: true, printBackground: true })
    }
    await context.close()
    checks.push(mobile ? '390px report, annotation selection and history filters' : 'desktop report, dialog focus, original text, cached example and printable PDF')
  }
  return checks
}
