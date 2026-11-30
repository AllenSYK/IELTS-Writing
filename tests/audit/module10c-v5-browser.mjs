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
  await shot('home')
  await root.getByRole('tab', { name: '批改报告' }).click()
  const overall = root.locator('[data-writing-overall]')
  await overall.waitFor()
  assert.equal(await overall.textContent(), '7.0')
  await root.getByRole('button', { name: '查看完整评价' }).click()
  const dialog = root.getByRole('dialog', { name: '总体评价' })
  await dialog.waitFor()
  await shot('home-review')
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

export async function verifyV5Stage({ stage, appOrigin, output, baseline }) {
  await mkdir(output, { recursive: true })
  const results = []
  for (const [device, engine, options] of devicesToCheck) {
    const browser = await engine.launch()
    try {
      for (const theme of ['light', 'dark']) {
        const context = await browser.newContext({ ...options, locale: 'zh-CN', colorScheme: theme, reducedMotion: 'reduce' })
        try {
          const page = await context.newPage()
          const errors = []
          const writes = []
          const images = {}
          page.on('pageerror', (error) => errors.push(error.message))
          page.on('request', (request) => {
            if (!['GET', 'HEAD'].includes(request.method()) && new URL(request.url()).pathname.startsWith('/api/')) {
              writes.push(new URL(request.url()).pathname)
            }
          })
          const shot = async (name) => {
            const file = `${device}-${theme}-${name}.png`
            await page.evaluate(() => document.fonts.ready)
            const png = await page.screenshot({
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
          assert.deepEqual(errors, [], `${device} ${theme} browser errors`)
          assert.deepEqual(writes, [], 'Homepage demo API mutations')
          results.push({ stage, device, theme, browser: browser.version(), ...result, images })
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
