import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright'

const desktop = { width: 1440, height: 900 }
const mobile = { width: 390, height: 844 }
const navLabels = ['写作练习', '雅思真题', '学习规划', '错题本', '历史记录', '学习分析']
const papers = Array.from({ length: 12 }, (_, i) => ({
  id: `paper-${i + 1}`, taskType: 'task2', title: `测试真题 ${i + 1}`, summary: 'Public transport in towns and cities.',
  createdAt: '2026-11-26', topics: []
}))

export async function verifyModule01({ appOrigin, dbOrigin, output, cookie, writer }) {
  const report = {}
  for (const [name, launch] of [
    ['Chrome', () => chromium.launch({ channel: 'chrome' })],
    ['WebKit', () => webkit.launch()]
  ]) {
    const browser = await launch()
    try {
      const context = await browser.newContext({ viewport: desktop, colorScheme: 'light' })
      await context.addCookies([{ name: 'sb-127-auth-token', value: cookie, url: appOrigin }])
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      await page.goto(appOrigin + '/design-system')
      const main = page.getByRole('main', { name: '' })
      await page.getByRole('heading', { name: '空与梦设计系统' }).waitFor()
      const primary = main.getByRole('button', { name: '主要操作' })
      assert.equal(await main.getByRole('button', { name: '不可用' }).isDisabled(), true)
      assert.equal(await main.getByRole('button', { name: '正在保存' }).getAttribute('aria-busy'), 'true')
      await primary.click()
      assert.equal(await primary.evaluate((node) => node.matches(':focus-visible')), false)
      await main.getByText('已选择主要操作').waitFor()

      const firstSegment = main.getByRole('radio', { name: '练习', exact: true })
      await firstSegment.focus()
      await page.keyboard.press('ArrowRight')
      assert.equal(await main.getByRole('radio', { name: '模考' }).isChecked(), true)
      assert.notEqual(await page.locator('.ds-segments-selection').evaluate((node) => getComputedStyle(node).transform), 'none')

      const nameInput = main.getByRole('textbox', { name: '练习名称' })
      await nameInput.fill('Writing workspace')
      assert.equal(await nameInput.inputValue(), 'Writing workspace')
      await main.getByRole('combobox', { name: '任务' }).selectOption('2')
      await main.getByRole('checkbox', { name: '保存到草稿' }).check()
      await main.getByRole('switch').check()
      assert.equal(await main.getByRole('switch').isChecked(), true)
      await main.getByRole('button', { name: '下个月' }).click()
      await main.getByRole('heading', { name: '2026年12月' }).waitFor()
      await main.getByRole('textbox', { name: '说明' }).fill('A note')
      await page.screenshot({ path: join(output, name.toLowerCase() + '-design-system.png') })

      const menuTrigger = main.getByRole('button', { name: '操作', exact: true })
      await menuTrigger.focus()
      await page.keyboard.press('ArrowDown')
      await main.getByRole('menu').waitFor()
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      await main.getByText('已选择归档').waitFor()
      assert.equal(await menuTrigger.evaluate((node) => node === document.activeElement), true)

      const popover = main.getByRole('button', { name: '更多信息' })
      await popover.click()
      await main.getByText('草稿设置').waitFor()
      await page.keyboard.press('Escape')
      await main.getByText('草稿设置').waitFor({ state: 'hidden' })

      const open = main.getByRole('button', { name: '打开弹窗' })
      await open.focus()
      await page.keyboard.press('Enter')
      const dialog = page.getByRole('dialog', { name: '练习设置' })
      await dialog.waitFor()
      assert.equal(await dialog.evaluate((node) => node.contains(document.activeElement)), true)
      await page.keyboard.press('Tab')
      assert.equal(await dialog.evaluate((node) => node.contains(document.activeElement)), true)
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      assert.equal(await open.evaluate((node) => node === document.activeElement), true)
      await open.click()
      await dialog.waitFor()
      await page.mouse.click(2, 2)
      await dialog.waitFor({ state: 'hidden' })

      await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
      assert.equal(await main.evaluate((node) => getComputedStyle(node).backgroundColor), 'rgb(21, 21, 21)')
      assert.ok(await primary.evaluate((node) => getComputedStyle(node).transitionDuration.split(',').every((duration) => parseFloat(duration) <= 0.001)))
      await page.goto(appOrigin + '/practice')
      const side = page.locator('.sidebar')
      const links = side.getByRole('navigation', { name: '主要页面' }).getByRole('link')
      assert.deepEqual(await links.allTextContents(), navLabels)
      await page.getByRole('button', { name: '收起主导航' }).click()
      await side.waitFor({ state: 'hidden' })
      await page.reload()
      await side.waitFor({ state: 'hidden' })
      await page.getByRole('button', { name: '展开主导航' }).click()
      await side.waitFor()
      assert.equal(await page.locator('.netwatch-status, .network-banner').count(), 0)

      await page.clock.install()
      let authLookups = 0
      await page.route(dbOrigin + '/auth/v1/user', async (route) => {
        authLookups += 1
        await route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': '*' }, json: { message: 'fixture unavailable' } })
      })
      await page.evaluate(() => window.dispatchEvent(new Event('blur')))
      await page.clock.fastForward(65_000)
      await page.evaluate(() => {
        window.dispatchEvent(new Event('focus'))
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
        window.dispatchEvent(new Event('online'))
      })
      const drafts = page.getByRole('button', { name: /草稿记录/ })
      await drafts.click()
      const draftDialog = page.getByRole('dialog', { name: '草稿记录' })
      await draftDialog.waitFor()
      await page.keyboard.press('Escape')
      await draftDialog.waitFor({ state: 'hidden' })
      await page.unroute(dbOrigin + '/auth/v1/user')
      assert.ok(authLookups > 0, 'resume triggered background session verification')

      let delivered = 0
      await page.route('**/api/past-papers?**', (route) => {
        delivered += 1
        return route.fulfill({ json: { success: true, items: papers, total: papers.length } })
      })
      await context.addInitScript((target) => {
        const original = window.fetch.bind(window)
        let first = true
        window.fetch = (input, init) => {
          if (first && typeof input === 'string' && input.startsWith('/api/past-papers?')) {
            first = false
            return original(target, init)
          }
          return original(input, init)
        }
      }, dbOrigin + '/stalled-body')
      await page.goto(appOrigin + '/ielts/past-papers')
      await page.getByRole('heading', { name: '题库暂时加载失败' }).waitFor({ timeout: 20_000 })
      assert.equal(delivered, 0)
      await page.getByRole('button', { name: '重试', exact: true }).click()
      const search = page.getByPlaceholder('搜索题目、关键词、来源')
      await search.fill('transport')
      await search.press('Enter')
      await page.getByRole('button', { name: '展开高级筛选' }).click()
      await page.getByRole('heading', { name: '测试真题 12', exact: true }).waitFor()
      const scroll = page.locator('.app-content')
      const scrollTarget = await scroll.evaluate((element) => {
        const target = Math.min(400, element.scrollHeight - element.clientHeight)
        element.scrollTo(0, target)
        return target
      })
      assert.ok(scrollTarget >= 80)
      await page.waitForFunction((target) => Object.entries(sessionStorage).some(
        ([key, val]) => key.includes('past-papers:scroll') && Number(val) >= target - 2
      ), scrollTarget)
      await page.locator('.sidebar-nav a[href="/practice"]').click()
      await page.waitForURL('**/practice')
      await page.locator('.sidebar-nav a[href="/ielts/past-papers"]').click()
      await page.waitForURL('**/ielts/past-papers')
      assert.equal(await search.inputValue(), 'transport')
      await page.getByRole('button', { name: '收起高级筛选' }).waitFor()
      await page.waitForFunction((target) => document.querySelector('.app-content')?.scrollTop >= target - 2, scrollTarget)

      await page.goto(appOrigin + writer)
      const editor = page.getByRole('textbox', { name: 'task1 writing editor' })
      await editor.fill('This browser retains the unsent essay.')
      await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
      assert.equal(await editor.inputValue(), 'This browser retains the unsent essay.')
      assert.equal(await page.locator('.sidebar').count(), 0)
      await page.route(dbOrigin + '/auth/v1/user', (route) => route.fulfill({
        status: 401, headers: { 'Access-Control-Allow-Origin': '*', 'X-Supabase-Api-Version': '2024-01-01' },
        json: { code: 'session_not_found', message: 'fixture session expired' }
      }))
      await page.clock.fastForward(65_000)
      await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
      await page.getByRole('link', { name: '重新登录后提交' }).waitFor()
      await editor.fill('The essay can still be edited after expiration.')
      assert.equal(await editor.inputValue(), 'The essay can still be edited after expiration.')
      assert.deepEqual(errors, [])
      await context.close()

      for (const viewport of [{ width: 768, height: 1024 }, mobile]) {
        const touch = await browser.newContext({ viewport, hasTouch: true, isMobile: true, reducedMotion: 'reduce' })
        try {
          await touch.addCookies([{ name: 'sb-127-auth-token', value: cookie, url: appOrigin }])
          const tablet = await touch.newPage()
          await tablet.goto(appOrigin + '/practice')
          const toggle = tablet.getByRole('button', { name: '展开主导航' })
          await toggle.tap()
          const drawer = tablet.getByRole('dialog', { name: '主导航' })
          await drawer.waitFor()
          assert.deepEqual(await drawer.getByRole('navigation', { name: '主要页面' }).getByRole('link').allTextContents(), navLabels)
          await drawer.getByRole('button', { name: '关闭主导航' }).tap()
          await drawer.waitFor({ state: 'hidden' })
          await toggle.tap()
          await drawer.waitFor()
          await drawer.getByRole('link', { name: '帮助与反馈' }).tap()
          await tablet.getByRole('link', { name: '隐私政策' }).waitFor()
          await tablet.getByRole('link', { name: '服务条款' }).waitFor()
        } finally {
          await touch.close()
        }
      }
      report[name] = { preview: true, desktop: true, tabletAndMobileTouch: true, timeoutAndFirstRetry: true, simulatedIdleMs: 65_000, backgroundAuthLookups: authLookups, editorPreserved: true, expiredSessionDraftPreserved: true, routeScrollAndFilters: true }
    } finally {
      await browser.close()
    }
  }
  return report
}
