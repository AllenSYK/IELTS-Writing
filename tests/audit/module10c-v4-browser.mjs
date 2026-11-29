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
  },
  B: async ({ go, page, shot }) => {
    await go('/')
    await page.getByRole('heading', { name: /雅思写作 AI 批改/ }).waitFor()
    await page.getByRole('navigation', { name: '官网导航' }).getByRole('link', { name: '会员方案' }).waitFor()
    await shot('homepage')
    await page.getByRole('tab', { name: '批改报告' }).click()
    await page.getByRole('button', { name: '查看完整评价' }).click()
    await page.getByRole('dialog', { name: '总体评价' }).waitFor()
    await shot('public-demo')
    await go('/login')
    await page.locator('#login-email').fill('preview@example.invalid')
    const password = page.locator('#login-password')
    await password.fill('fixture-input')
    await page.getByRole('button', { name: '显示密码' }).click()
    assert.equal(await password.getAttribute('type'), 'text')
    await page.getByRole('button', { name: '显示密码', pressed: true }).click()
    assert.equal(await password.getAttribute('type'), 'password')
    await shot('login')
    await go('/register')
    await page.getByRole('heading', { name: '注册账号' }).waitFor()
    await shot('register')
    await go('/forgot-password')
    await page.getByRole('heading', { name: '验证你的邮箱' }).waitFor()
    await shot('recovery')
  },
  C: async ({ go, page, shot, writer }) => {
    await go('/practice', 'member')
    const mock = page.getByRole('radio', { name: '完整模考' })
    await mock.locator('..').click()
    assert.ok(await mock.isChecked())
    await page.getByRole('button', { name: '开始练习', exact: true }).click()
    await page.getByRole('dialog', { name: /开始完整模考/ }).waitFor()
    await shot('practice-confirm')
    await page.keyboard.press('Escape')
    await shot('practice')
    await go('/ielts/past-papers', 'member')
    const filters = page.getByRole('button', { name: '展开高级筛选' })
    await filters.click()
    await page.getByRole('textbox', { name: /考试地区/ }).waitFor()
    await shot('question-bank')
    await go('/practice/upload', 'member')
    await page.getByRole('radio', { name: '粘贴文字' }).check()
    await page.getByRole('textbox', { name: '题目正文' }).fill('Discuss both views and give your own opinion.')
    await shot('upload')
    await go(writer, 'member')
    await page.locator('.task1-visual [data-renderer] svg').waitFor()
    const editor = page.getByRole('textbox', { name: 'task1 writing editor' })
    await editor.fill('The chart compares the observed values over time.')
    await shot('writer')
    await page.getByRole('button', { name: '退出', exact: true }).click()
    await page.getByRole('dialog', { name: '退出当前写作？' }).getByRole('button', { name: '保存并退出' }).click()
    await page.waitForURL('**/practice')
  },
  D: async ({ go, page, shot, recordId }) => {
    await go('/history', 'member')
    await page.getByRole('textbox', { name: '搜索历史记录' }).fill('Audit fixture')
    const record = page.locator('.history-card').filter({ hasText: 'Audit fixture report' })
    await record.waitFor()
    await shot('history')
    await record.getByRole('link', { name: '查看详情' }).click()
    await page.waitForURL('**/result?id=' + recordId)
    const overall = page.locator('[data-writing-overall]')
    await overall.waitFor()
    assert.equal(await overall.textContent(), '6.5')
    await shot('report')
    await page.getByRole('tab', { name: '批改标注' }).click()
    await page.locator('.annotation-mark').first().click()
    const annotation = page.getByRole('dialog', { name: '原文批注' })
    await annotation.waitFor()
    await shot('annotation')
    await annotation.getByRole('button', { name: '关闭', exact: true }).click()
    await go('/result/print/' + recordId, 'member')
    await page.getByRole('button', { name: '打印或保存为 PDF' }).waitFor()
    await shot('print')
  },
  E: async ({ go, page, shot }) => {
    await go('/study-plan', 'member')
    const calendar = page.getByRole('table', { name: /学习日历/ })
    await calendar.waitFor()
    const month = await calendar.getByRole('caption').textContent()
    await page.getByRole('button', { name: '下个月' }).click()
    await page.waitForFunction(previous => document.querySelector('.ds-calendar caption')?.textContent !== previous, month)
    await shot('calendar')
    await page.getByRole('button', { name: /目标设置|设置学习目标/ }).click()
    await page.getByRole('dialog', { name: '目标设置' }).getByRole('button', { name: '保存设置' }).waitFor()
    await shot('plan-settings')
    await go('/analytics', 'member')
    const range = page.getByRole('combobox', { name: '统计范围' })
    await range.selectOption('30')
    await page.getByRole('heading', { name: /近\s*30\s*天写作趋势与题型/ }).waitFor()
    await shot('analysis')
    await go('/study-plan/errors', 'member')
    await page.getByRole('combobox', { name: '分类' }).waitFor()
    await shot('notebook')
    await page.getByRole('link', { name: '写作专项与错题复习' }).click()
    await page.getByRole('heading', { name: '专项练习', exact: true }).waitFor()
    await shot('skills')
  },
  F: async ({ go, page, shot, device }) => {
    await go('/billing', 'member')
    await page.getByRole('heading', { name: '当前权益' }).waitFor()
    await page.getByText('暂无单次会员订单。').waitFor()
    await page.getByRole('button', { name: '刷新订单' }).click()
    await page.getByRole('progressbar').first().waitFor()
    await shot('membership')
    await page.getByRole('link', { name: '邀请码与奖励' }).click()
    await page.getByRole('textbox', { name: '邀请码', exact: true }).waitFor()
    await shot('invitations')
    await go('/pricing', 'member')
    const tier = page.getByRole('form', { name: '会员方案' }).locator('input[name="tier"][value="max"]')
    await tier.locator('..').click()
    assert.ok(await tier.isChecked())
    await shot('pricing')
    await go('/settings', 'member')
    await page.getByRole('heading', { name: '隐私与学习数据' }).waitFor()
    await shot('account')
    await go('/support', 'member')
    const faq = page.locator('.faq-list button').first()
    await faq.click()
    const dialog = page.getByRole('dialog')
    await dialog.waitFor()
    await shot('support')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await go('/admin/login')
    await page.getByRole('heading', { name: '管理员登录' }).waitFor()
    await shot('admin-login')
    await go('/admin', 'admin')
    await page.getByRole('heading', { name: '管理中心', exact: true }).waitFor()
    await page.locator('button:enabled').filter({ hasText: '导出数据' }).waitFor()
    const membershipLink = page.locator('.admin-topbar').getByRole('link', { name: '会员管理' })
    assert.ok(await membershipLink.evaluate(link => {
      const label = link.querySelector('span')
      return label && getComputedStyle(label).color === getComputedStyle(link).color
    }))
    await shot('admin-overview')
    if (device === 'phone') {
      await page.getByRole('button', { name: '打开导航' }).click()
      await page.getByRole('navigation', { name: '管理后台页面' }).filter({ visible: true }).waitFor()
      await shot('admin-navigation')
    }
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
          const overflow = await page.evaluate(() => [
            document.documentElement, ...document.querySelectorAll('.app-content, .admin-main-content')
          ].filter(element => element.scrollWidth > element.clientWidth + 1)
            .map(element => ({ selector: element.className, content: element.scrollWidth, available: element.clientWidth })))
          assert.deepEqual(overflow, [], filename + ' horizontal overflow')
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
