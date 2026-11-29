import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, webkit, devices } from 'playwright'

const stages = {
  A: async ({ go, page, shot }) => {
    await go('/design-system')
    await page.getByRole('heading', { name: '空与梦设计系统' }).waitFor()
    await page.keyboard.press('Tab')
    const primary = page.getByRole('button', { name: '主要操作' })
    await primary.focus()
    assert.equal(await primary.evaluate(element => getComputedStyle(element).outlineWidth), '2px')
    await primary.click()
    await page.getByText('已选择主要操作').waitFor()
    await shot('design-system')
    const trigger = page.getByRole('button', { name: '打开弹窗' })
    await trigger.click()
    const dialog = page.getByRole('dialog', { name: '练习设置' })
    await dialog.waitFor()
    assert.ok(await dialog.evaluate(element => element.matches(':modal') && element.contains(document.activeElement)))
    await shot('dialog')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.textContent === '打开弹窗')
  }
}

export async function verifyV4Stage({ stage, appOrigin, cookie, adminCookie, writer, recordId, output }) {
  const results = []
  await mkdir(output, { recursive: true })
  const selected = stage === 'all' ? Object.keys(stages) : [stage]
  for (const id of selected) {
    assert.ok(stages[id], 'Unknown V4 stage: ' + id)
    for (const [device, engine, options] of [
      ['desktop', chromium, { viewport: { width: 1440, height: 900 }, colorScheme: 'light' }],
      ['phone', webkit, { ...devices['iPhone 13'], colorScheme: 'dark' }]
    ]) {
      const browser = await engine.launch()
      try {
        const context = await browser.newContext({ ...options, locale: 'zh-CN', reducedMotion: 'reduce' })
        const page = await context.newPage()
        page.setDefaultTimeout(12000)
        const errors = []
        const captures = []
        page.on('pageerror', error => errors.push(error.message))
        const go = async (path, access) => {
          await context.clearCookies()
          if (access) await context.addCookies([{ name: 'sb-127-auth-token', value: access === 'admin' ? adminCookie : cookie, url: appOrigin }])
          const response = await page.goto(appOrigin + path, { waitUntil: 'load' })
          assert.equal(response.status(), 200, path)
          assert.equal(new URL(page.url()).pathname, new URL(path, appOrigin).pathname, path)
        }
        const shot = async (name, locator) => {
          const filename = `V4-${id}-${device}-${name}.png`
          await page.evaluate(() => document.fonts.ready)
          const viewport = await page.evaluate(() => ({
            content: document.documentElement.scrollWidth, available: document.documentElement.clientWidth
          }))
          assert.ok(viewport.content <= viewport.available + 1, `${filename} overflows: ${JSON.stringify(viewport)}`)
          await (locator ?? page).screenshot({ path: join(output, filename), animations: 'disabled' })
          captures.push(filename)
        }
        await stages[id]({ go, page, shot, writer, recordId, device })
        assert.deepEqual(errors, [], 'Uncaught browser errors')
        results.push({ stage: id, device, version: browser.version(), captures })
        console.log(`V4-${id} ${device}: ${captures.length} visual captures`)
      } finally {
        await browser.close()
      }
    }
  }
  return results
}
