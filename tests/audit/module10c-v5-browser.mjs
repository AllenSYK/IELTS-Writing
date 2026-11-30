import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, devices, webkit } from 'playwright'

const devicesToCheck = [
  ['desktop', chromium, { viewport: { width: 1440, height: 900 } }],
  ['phone', webkit, devices['iPhone 13']]
]

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')

async function verifyHomepage({ page, appOrigin, shot, theme }) {
  const response = await page.goto(appOrigin + '/?invite=sample', { waitUntil: 'load' })
  assert.equal(response.status(), 200)
  const root = page.locator('[data-public-site]')
  const heading = root.getByRole('heading', { level: 1 })
  assert.match(await heading.innerText(), /雅思写作 AI 批改/)
  await page.waitForFunction(() => document.querySelector('header a[href="/register?invite=SAMPLE"]'))
  const seo = await page.evaluate(() => ({
    title: document.title,
    canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href'),
    description: document.querySelector('meta[name="description"]')?.getAttribute('content'),
    openGraphUrl: document.querySelector('meta[property="og:url"]')?.getAttribute('content'),
    schema: JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)
  }))
  assert.equal(seo.canonical, seo.openGraphUrl)
  assert.ok(seo.title && seo.description && seo.schema['@graph'].length)
  const style = await root.evaluate((node) => {
    const style = getComputedStyle(node)
    return Object.fromEntries([
      'background-color', 'color', 'font-family', '--font-editorial', '--home-rule-subtle',
      '--home-control-border', '--home-solid-bg', '--home-solid-ink', '--radius-button'
    ].map((property) => [property, style.getPropertyValue(property).trim()]))
  })
  await root.getByRole('tab', { name: '写作界面' }).waitFor()
  await root.locator('header img').first().evaluate((image) => image.decode())
  await page.evaluate(async () => {
    await document.fonts.ready
    const frame = document.querySelector('.app-route-root')
    frame.scrollTo({ top: 0, behavior: 'instant' })
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  await shot('home')
  await root.getByRole('tab', { name: '批改报告' }).click()
  const overall = root.locator('[data-writing-overall]')
  await overall.waitFor()
  assert.equal(await overall.textContent(), '7.0')
  await root.getByRole('button', { name: '查看完整评价' }).click()
  const dialog = root.getByRole('dialog', { name: '总体评价' })
  await dialog.waitFor()
  await shot('home-review', dialog)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await root.locator('.annotation-mark').first().click()
  const annotation = root.getByRole('dialog', { name: '原文批注' })
  await annotation.getByRole('button', { name: '关闭', exact: true }).click()
  await annotation.waitFor({ state: 'hidden' })
  await root.getByRole('tab', { name: '专项训练' }).click()
  await root.getByRole('heading', { name: '针对性语法准确性训练' }).waitFor()
  await root.getByRole('tab', { name: '学习规划' }).click()
  const schedule = root.getByRole('group', { name: '选择规划日程查看任务详情' })
  const secondDay = schedule.getByRole('button').nth(1)
  await secondDay.click()
  assert.equal(await secondDay.getAttribute('aria-pressed'), 'true')
  const toggle = root.getByRole('button', { name: '深色模式' })
  await toggle.click()
  await page.reload({ waitUntil: 'load' })
  await page.waitForFunction(dark => document.querySelector('button[aria-label="深色模式"]')?.getAttribute('aria-pressed') === String(dark), theme === 'light')
  assert.notEqual(await root.evaluate(node => getComputedStyle(node).backgroundColor), style['background-color'])
  return { seo, style }
}

async function focusStyle(control) {
  return control.evaluate((node) => {
    const style = getComputedStyle(node)
    return { outline: style.outlineStyle, width: style.outlineWidth, shadow: style.boxShadow,
      border: style.borderColor, background: style.backgroundColor }
  })
}

async function verifyControls({ context, page, appOrigin, cookie, shot, device }) {
  await context.addCookies([{ name: 'sb-127-auth-token', value: cookie, url: appOrigin }])
  assert.equal((await page.goto(appOrigin + '/ielts/past-papers')).status(), 200)
  const toolbar = page.getByRole('group', { name: '真题工具栏', exact: true })
  const advanced = toolbar.getByRole('button', { name: '高级筛选' })
  await toolbar.waitFor()
  assert.equal(await page.getByRole('heading', { level: 1, name: '雅思真题' }).count(), 1)
  assert.equal(await advanced.getAttribute('aria-expanded'), 'false')
  assert.equal(await page.getByRole('group', { name: '考试日期' }).isVisible(), false)
  const defaultControls = [toolbar.getByRole('searchbox'), toolbar.getByRole('combobox', { name: '任务类型' }),
    toolbar.getByRole('combobox', { name: '排序' }), advanced, toolbar.getByRole('button', { name: '换一批' })]
  const boxes = await Promise.all(defaultControls.map(control => control.boundingBox()))
  const expectedHeight = device === 'phone' ? 44 : 36
  const allHeights = boxes.map(box => box.height)
  assert.ok(allHeights.every(height => Math.abs(height - expectedHeight) <= 1), `toolbar heights: ${allHeights}`)
  const centers = boxes.map(box => box.y + box.height / 2)
  if (device === 'desktop') assert.ok(Math.max(...centers) - Math.min(...centers) <= 1, `toolbar centers: ${centers}`)
  const introGap = await page.getByRole('main', { name: '雅思真题', exact: true }).evaluate((main) =>
    main.querySelector('form').getBoundingClientRect().top - document.querySelector('.app-header').getBoundingClientRect().bottom)
  assert.ok(introGap >= 20 && introGap <= 28, `AppHeader gap: ${introGap}`)
  await page.getByRole('heading', { name: '暂无已发布真题' }).waitFor()
  await shot('papers')

  await (device === 'phone' ? advanced.tap() : advanced.click())
  assert.equal(await advanced.getAttribute('aria-expanded'), 'true')
  assert.equal((await focusStyle(advanced)).outline, 'none')
  const range = page.getByRole('group', { name: '考试日期' })
  const start = range.getByLabel('开始日期')
  const end = range.getByLabel('结束日期')
  assert.equal(await start.inputValue(), '')
  assert.equal(await end.inputValue(), '')
  const dates = await Promise.all([start.boundingBox(), end.boundingBox()])
  assert.ok(dates.every(box => Math.abs(box.height - expectedHeight) <= 1), `date heights: ${dates.map(box => box.height)}`)
  assert.ok(Math.abs(dates[0].y + dates[0].height / 2 - dates[1].y - dates[1].height / 2) <= 1)
  assert.equal(await start.getAttribute('type'), 'text')
  assert.equal(await start.getAttribute('placeholder'), '开始日期')
  await shot('papers-advanced')
  const viewports = []
  if (device === 'desktop') {
    const original = page.viewportSize()
    for (const width of [1920, 1280, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: original.height })
      const overflow = await page.evaluate(() =>
        [...document.querySelectorAll('html, .app-content, main[aria-label="雅思真题"]')].some(element =>
          element.scrollWidth > element.clientWidth + 1))
      assert.equal(overflow, false, `papers at ${width}px`)
      viewports.push(width)
    }
    await page.setViewportSize(original)
  }

  const dateRequest = page.waitForRequest((req) => {
    const url = new URL(req.url())
    return url.pathname === '/api/past-papers' && url.searchParams.get('examDateFrom') === '2026-01-01' &&
      url.searchParams.get('examDateTo') === '2026-11-30'
  })
  await start.fill('2026-01-01')
  await end.fill('2026-11-30')
  await dateRequest
  await page.getByRole('button', { name: '清除筛选', exact: true }).click()
  assert.equal(await start.inputValue(), '')
  assert.equal(await end.inputValue(), '')
  const search = toolbar.getByRole('searchbox')
  const searchBefore = await focusStyle(search)
  await search.click()
  assert.deepEqual(await focusStyle(search), searchBefore)
  await search.fill('transport')
  const searchRequest = page.waitForResponse((response) => {
    const url = new URL(response.url())
    return url.pathname === '/api/past-papers' && url.searchParams.get('search') === 'transport'
  })
  await toolbar.getByRole('button', { name: '搜索', exact: true }).click()
  assert.equal((await searchRequest).status(), 200)
  await page.getByRole('heading', { name: '没有符合当前筛选条件的真题' }).waitFor()
  await toolbar.getByRole('combobox', { name: '任务类型' }).selectOption('task2')
  assert.equal(await page.getByRole('combobox', { name: 'Task 1 类型' }).count(), 0)
  assert.equal(await page.getByRole('combobox', { name: 'Task 2 题型' }).count(), 1)

  assert.equal((await page.goto(appOrigin + '/practice')).status(), 200)
  const launch = page.getByRole('button', { name: '开始练习', exact: true })
  await (device === 'phone' ? launch.tap() : launch.click())
  const dialog = page.getByRole('dialog', { name: /^开始.*练习/ })
  await dialog.waitFor()
  const cancel = dialog.getByRole('button', { name: '取消' })
  assert.equal(await cancel.evaluate(node => node === document.activeElement), true)
  assert.equal((await focusStyle(cancel)).outline, 'none')
  assert.equal((await focusStyle(cancel)).shadow, 'none')
  await shot('practice-confirm')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.activeElement?.textContent === '开始练习')
  await page.keyboard.press('Enter')
  await dialog.waitFor()
  assert.equal((await focusStyle(cancel)).width, '2px')
  await shot('practice-confirm-keyboard')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })

  const formResponse = await page.goto(appOrigin + '/design-system')
  assert.equal(formResponse.status(), 200)
  const name = page.getByRole('textbox', { name: '练习名称' })
  const select = page.getByRole('combobox', { name: '任务', exact: true })
  const formHeights = await Promise.all([name, select].map(async (field) => (await field.boundingBox()).height))
  assert.ok(formHeights.every(height => Math.abs(height - (device === 'phone' ? 44 : 40)) <= 1), `form heights: ${formHeights}`)
  await page.getByRole('button', { name: '打开弹窗' }).click()
  const settings = page.getByRole('dialog', { name: '练习设置' })
  assert.equal((await focusStyle(settings.getByRole('button', { name: '关闭', exact: true }))).outline, 'none')
  await settings.getByRole('button', { name: '关闭', exact: true }).click()
  await settings.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.activeElement?.textContent === '打开弹窗')
  if (device === 'desktop') {
    await page.emulateMedia({ forcedColors: 'active' })
    await page.waitForFunction(() => matchMedia('(forced-colors: active)').matches)
    await name.focus()
    await page.keyboard.press('Tab')
    const description = page.getByRole('textbox', { name: '说明' })
    assert.equal(await description.evaluate(node => node === document.activeElement), true)
    const forcedFocus = await focusStyle(description)
    assert.equal(forcedFocus.outline, 'solid')
    assert.ok(Number.parseFloat(forcedFocus.width) >= 2)
  }
  return { toolbarHeights: allHeights, toolbarCenters: centers, dateHeights: dates.map(box => box.height), introGap, formHeights, viewports }
}

export async function verifyV5Stage({ stage, appOrigin, cookie, output, baseline }) {
  await mkdir(output, { recursive: true })
  const results = []
  const previous = baseline ? JSON.parse(await readFile(join(baseline, 'browser.json'), 'utf8')).module10cV5 : []
  for (const [device, engine, options] of devicesToCheck) {
    const browser = await engine.launch()
    try {
      for (const theme of ['light', 'dark']) {
        const context = await browser.newContext({ ...options, locale: 'zh-CN', colorScheme: theme, reducedMotion: 'reduce' })
        try {
          const page = await context.newPage()
          page.setDefaultTimeout(12000)
          const errors = []
          const writes = []
          const images = {}
          page.on('pageerror', (error) => errors.push(error.message))
          page.on('request', (request) => {
            if (!['GET', 'HEAD'].includes(request.method()) && new URL(request.url()).pathname.startsWith('/api/')) {
              writes.push(new URL(request.url()).pathname)
            }
          })
          const shot = async (name, locator) => {
            const file = `${device}-${theme}-${name}.png`
            await page.evaluate(() => document.fonts.ready)
            const png = await (locator ?? page).screenshot({
              path: join(output, file),
              animations: 'disabled',
              style: 'nextjs-portal { display: none !important; }'
            })
            images[file] = digest(png)
            if (baseline && name.startsWith('home')) {
              assert.equal(images[file], digest(await readFile(join(baseline, file))), file)
            }
          }
          const result = await verifyHomepage({ page, appOrigin, shot, theme })
          if (baseline) {
            const original = previous.find(row => row.device === device && row.theme === theme)
            assert.deepEqual(result, { seo: original.seo, style: original.style })
          }
          assert.deepEqual(errors, [], `${device} ${theme} browser errors`)
          assert.deepEqual(writes, [], 'Homepage demo API mutations')
          const controls = stage === 'A' ? await verifyControls({ context, page, appOrigin, cookie, shot, device }) : undefined
          assert.deepEqual(errors, [], `${device} ${theme} browser errors`)
          results.push({ stage, device, theme, browser: browser.version(), ...result, controls, images })
          console.log(`V5-${stage} ${device} ${theme}: ${Object.keys(images).length} captures`)
        } finally {
          await context.close()
        }
      }
    } finally {
      await browser.close()
    }
  }
  return results
}
