import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, webkit, devices } from 'playwright'
import { captureReleaseReview } from './module10b-review.mjs'

const viewport = { width: 1440, height: 900 }

async function styles(node) {
  return node.evaluate(element => {
    const computed = getComputedStyle(element)
    const properties = ['display', 'height', 'minHeight', 'maxHeight', 'width', 'padding', 'gap', 'gridTemplateRows',
      'fontSize', 'lineHeight', 'color', 'backgroundColor', 'borderColor', 'boxShadow', 'outlineStyle', 'outlineColor',
      'resize', 'position', 'alignItems', 'colorScheme', 'textDecorationLine']
    const rect = element.getBoundingClientRect()
    const sources = []
    function inspect(rules, sheet) {
      for (const rule of rules) {
        if (rule instanceof CSSMediaRule && !matchMedia(rule.conditionText).matches) continue
        if (rule instanceof CSSSupportsRule && !CSS.supports(rule.conditionText)) continue
        if (rule.selectorText) {
          try {
            if (element.matches(rule.selectorText) && /outline|box-shadow|background|height|grid-template-rows/.test(rule.style.cssText)) sources.push([sheet, rule.selectorText])
          } catch {}
        }
        if (rule.cssRules) inspect(rule.cssRules, sheet)
      }
    }
    for (const sheet of document.styleSheets) {
      try { inspect(sheet.cssRules, sheet.href && new URL(sheet.href).pathname) } catch {}
    }
    return {
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      focusVisible: element.matches(':focus-visible'), modal: element.matches(':modal'),
      styles: Object.fromEntries(properties.map(key => [key, computed[key]])), sources
    }
  })
}

export async function capture10c({ appOrigin, cookie, adminCookie, writer, recordId, output }) {
  const results = {}
  await mkdir(join(output, 'interactions'), { recursive: true })
  for (const [name, engine, options, device] of [
    ['chrome', chromium, { channel: 'chrome' }, { viewport }],
    ['webkit', webkit, {}, { viewport }],
    ['touch', webkit, {}, devices['iPhone 13']]
  ]) {
    const browser = await engine.launch(options)
    const context = await browser.newContext({
      ...device, locale: 'zh-CN', timezoneId: 'Europe/London', colorScheme: 'light', reducedMotion: 'reduce',
      recordVideo: { dir: join(output, 'video') }
    })
    const page = await context.newPage()
    const checks = {}
    const failures = []
    const shot = async (id, node) => {
      checks[id] = node ? await styles(node) : null
      await page.screenshot({ path: join(output, 'interactions', name + '-' + id + '.png'), animations: 'disabled' })
    }
    const go = path => page.goto(appOrigin + path, { waitUntil: 'load' })
    const run = async (id, check) => {
      try { await check() } catch (error) { failures.push({ id, message: error.message.split('\n').slice(0, 6).join('\n') }) }
    }
    page.setDefaultTimeout(6500)
    await run('website', async () => {
      await go('/')
      const essay = page.locator('[aria-label="示例作文（只读）"], [aria-label="示例作文"]').first()
      await essay.click()
      await shot('essay', essay)
      const report = page.getByRole('tab', { name: '批改报告' })
      await report.click()
      await shot('report-tab', report)
      await shot('report-panel', page.getByRole('tabpanel').first())
      await page.getByRole('button', { name: '查看完整评价' }).click()
      await shot('overall', page.getByRole('dialog', { name: '总体评价' }))
      const x = page.getByRole('dialog', { name: '总体评价' }).getByRole('button', { name: '关闭', exact: true })
      await shot('close-button', x)
      await x.click()
      const criterion = page.getByRole('button', { name: /评分详情/ }).first()
      await criterion.click()
      await shot('criterion', page.getByRole('dialog').filter({ visible: true }))
      await page.getByRole('dialog').filter({ visible: true }).getByRole('button', { name: '关闭', exact: true }).click()
      const annotation = page.locator('.annotation-mark').first()
      await annotation.click()
      await shot('annotation-trigger', annotation)
      const inspector = page.getByRole('dialog', { name: '原文批注' })
      await shot('annotation', inspector)
      const next = inspector.getByRole('button', { name: '下一个' })
      if (await next.count()) await next.click()
      await inspector.getByRole('button', { name: '关闭', exact: true }).click()
      const writing = page.getByRole('tab', { name: '写作界面' })
      await report.focus()
      await page.keyboard.press('ArrowLeft')
      await shot('tab-keyboard-focus', writing)
    })
    await context.addCookies([{ name: 'sb-127-auth-token', value: cookie, url: appOrigin }])
    await run('writing', async () => {
      await go(writer)
      const editor = page.getByRole('textbox', { name: /作文/ }).first()
      const field = await editor.count() ? editor : page.locator('textarea').first()
      await page.locator('.task1-visual [data-renderer] svg').first().waitFor()
      await field.click()
      await field.fill('The chart compares population across several years.')
      await shot('editor', field)
      await page.locator('button.exam-exit').click()
      const dialog = page.getByRole('dialog', { name: '退出当前写作？' })
      await shot('exit', dialog)
      checks.timer = await page.locator('.exam-timer').innerText()
      checks.exitFooter = await styles(dialog.locator('footer'))
      if (process.env.MODULE10C_ASSERT === '1') {
        await page.route('**/api/user/writing-drafts', route => route.fulfill({ status: 500, json: { message: '隔离验证：无法保存' } }))
        await dialog.getByRole('button', { name: '保存并退出' }).click()
        await dialog.getByRole('button', { name: '重试保存' }).waitFor()
        assert.equal(await field.inputValue(), 'The chart compares population across several years.')
        assert.match(page.url(), /\/write\/task1/)
        await shot('exit-save-failed', dialog)
        await page.unroute('**/api/user/writing-drafts')
      }
      await shot('exit-actions', dialog.getByRole('button', { name: /保存并退出|重试保存/ }))
      checks['exit-cancel'] = await styles(dialog.getByRole('button', { name: '继续写作' }))
      await dialog.getByRole('button', { name: '继续写作' }).click()
      await page.locator('button.exam-exit').click()
      await dialog.getByRole('button', { name: '保存并退出' }).click()
      await page.waitForURL('**/practice')
      checks.saved = true
    })
    await run('pricing', async () => {
      await go('/pricing')
      const form = page.getByRole('form', { name: '会员方案' }).filter({ visible: true })
      const radio = form.locator('input[name="tier"][value="max"]')
      const option = form.locator('label:has(input[name="tier"][value="max"])')
      await option.click()
      await shot('tier', option)
      checks.tier.checked = await radio.isChecked()
    })
    await run('quota', async () => {
      await go('/billing')
      if (name === 'touch') await page.getByRole('button', { name: '展开主导航' }).click()
      const quota = page.locator('button.sidebar-usage, button[data-quota-trigger]').filter({ visible: true })
      if (name === 'touch') await quota.tap()
      else await quota.hover()
      const popup = page.locator('[data-quota-panel], [role="tooltip"]').filter({ visible: true }).first()
      await popup.waitFor({ state: 'visible' })
      await shot('quota-popup', popup)
      checks.quotaText = await popup.innerText()
      checks.quotaPath = new URL(page.url()).pathname
      if (process.env.MODULE10C_ASSERT === '1') {
        const row = quota.locator('..')
        const link = row.getByRole('link', { name: '会员中心' })
        const icon = await styles(link.locator('svg'))
        const text = await styles(link.locator('span'))
        checks.memberAlignment = Math.abs(icon.rect.y + icon.rect.height / 2 - text.rect.y - text.rect.height / 2)
        checks.quotaTouchTarget = await styles(quota)
        assert.ok(checks.memberAlignment <= 1)
        assert.ok(name !== 'touch' || checks.quotaTouchTarget.rect.width >= 44)
        if (name !== 'touch') {
          await page.keyboard.press('Escape')
          await popup.waitFor({ state: 'hidden' })
          await page.getByRole('button', { name: '收起主导航' }).click()
          await quota.waitFor({ state: 'hidden' })
          await page.getByRole('button', { name: '展开主导航' }).click()
          await quota.waitFor({ state: 'visible' })
        }
      }
    })
    await run('calendar', async () => {
      await go('/study-plan')
      await page.getByRole('button', { name: '下个月' }).first().click()
      await shot('calendar', page.locator('.ds-calendar, .study-calendar, [aria-label="月历"]').first())
    })
    await run('focus-and-select', async () => {
      await go('/ielts/past-papers')
      const select = page.locator('select').filter({ visible: true }).first()
      if (await select.count()) {
        await select.click()
        await shot('select', select)
        const enabled = await select.locator('option:enabled').evaluateAll(options => options.map(option => option.value))
        if (enabled.length > 1) await select.selectOption(enabled[1])
      }
      await context.clearCookies()
      await go('/login')
      const input = page.locator('input[name=email]')
      await input.click()
      await shot('auth-input', input)
      await page.keyboard.press('Tab')
      const focused = page.locator(':focus-visible').first()
      if (await focused.count()) await shot('keyboard-focus', focused)
    })
    if (process.env.MODULE10C_ASSERT === '1') await run('assertions', async () => {
      assert.ok(checks.exit.rect.height < 220 && checks.exit.rect.height > 95, 'Confirmation must be content-sized')
      assert.ok(checks['exit-save-failed'].rect.height > checks.exit.rect.height, 'Confirmation height must respond to content')
      assert.equal(checks['exit-actions'].rect.height, checks['exit-cancel'].rect.height)
      assert.deepEqual(checks['exit-actions'].styles.boxShadow, 'none')
      assert.equal(checks.annotation.modal, name === 'touch')
      assert.equal(checks.editor.styles.outlineStyle, 'none')
      assert.match(checks['tab-keyboard-focus'].styles.textDecorationLine, /underline/)
      assert.equal(checks.essay.styles.outlineStyle, 'none')
      assert.equal(checks['close-button'].styles.boxShadow, 'none')
      assert.match(checks.quotaText, /24 小时[\s\S]*65%/)
      assert.equal(checks.quotaPath, '/billing')
      assert.equal(checks.tier.checked, true)
      assert.equal(checks.saved, true)
    })
    await context.close()
    const video = await page.video()?.path()
    results[name] = { version: browser.version(), checks, failures, video: video?.split('/').at(-1) }
    await writeFile(join(output, 'interactions.json'), JSON.stringify(results, null, 2))
    await browser.close()
  }
  if (process.env.MODULE10C_ROUTES === '1') {
    results.routes = await captureReleaseReview({ appOrigin, cookie, adminCookie, writer, recordId, output, expanded: true })
  }
  const failures = Object.entries(results).flatMap(([engine, result]) =>
    result.checks ? result.failures.map(failure => ({ engine, ...failure })) : [])
  await writeFile(join(output, 'interactions.json'), JSON.stringify(results, null, 2))
  if (process.env.MODULE10C_ASSERT === '1') assert.deepEqual(failures, [], 'Browser regression failures')
  return results
}
