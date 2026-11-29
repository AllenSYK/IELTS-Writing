import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const announcement = { id: '00000000-0000-4000-8000-000000000091', version: 1 }
const ticket = { id: '00000000-0000-4000-8000-000000000092', message: '无法打开练习页面。',
  subject: '练习页面问题', category: 'bug', priority: 'normal', status: 'pending', created_at: '2026-11-25T12:00:00Z', resolution_note: null }

export function websiteFixture(actor, admin) {
  let item = null
  let claimed = false
  let read = false
  const support = { ...ticket, user_id: actor.id }
  const events = []
  async function handle(resource, request, url, send, row) {
    const input = async () => {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      return JSON.parse(Buffer.concat(chunks))
    }
    if (resource === 'rpc/admin_site_announcements') {
      send(item ? [{ ...item, displayed: Number(claimed), dismissed: Number(read), read_count: Number(read) }] : [])
    } else if (resource === 'rpc/admin_site_announcement') {
      const body = await input()
      assert.equal(body.p_admin, admin.id)
      if (body.p_action === 'create') {
        item = { ...announcement, title: body.p_title, content: body.p_content, audience: body.p_audience,
          status: 'draft', expires_at: body.p_expires, published_at: null }
      } else if (body.p_action === 'publish') {
        assert.equal(body.p_id, item.id)
        item = { ...item, status: 'published', published_at: new Date().toISOString() }
      } else assert.fail('unexpected command ' + body.p_action)
      send(item)
    } else if (resource === 'rpc/claim_site_announcement') {
      const { p_user, p_session } = await input()
      assert.equal(p_user, actor.id)
      assert.match(p_session, /^[0-9a-f-]{36}$/)
      if (claimed || item?.status !== 'published') send([])
      else {
        claimed = true
        send([{ ...announcement, title: item.title, content: item.content }])
      }
    } else if (resource === 'rpc/ack_site_announcement') {
      const { p_user, p_id, p_version, p_read } = await input()
      assert.equal(p_user, actor.id)
      assert.equal(p_id, announcement.id)
      assert.equal(p_version, 1)
      read = p_read
      send(true)
    } else if (resource === 'support_feedback') {
      if (url.searchParams.has('id') && url.searchParams.get('id') !== 'eq.' + support.id) row(null)
      else row({ ...support })
    } else if (resource === 'support_feedback_events') send(events)
    else if (resource === 'rpc/update_support_feedback_thread') {
      const body = await input()
      assert.equal(body.p_id, support.id)
      assert.equal(body.p_actor, body.p_admin ? admin.id : actor.id)
      support.status = body.p_status ?? 'reviewing'
      events.push({ id: body.p_event, actor_role: body.p_admin ? 'admin' : 'user',
        message: body.p_message, created_at: new Date().toISOString(), status: support.status })
      send(support.status)
    } else return false
    return true
  }
  return { handle, summary: () => ({ claimed, read, eventCount: events.length, status: support.status }) }
}

export async function verifyModule09({ browser, appOrigin, cookie, adminCookie, output, fixture, recordId }) {
  const session = async (value, width) => {
    const context = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true,
      permissions: ['clipboard-read', 'clipboard-write'], locale: 'zh-CN' })
    if (value) await context.addCookies([{ name: 'sb-127-auth-token', value, url: appOrigin }])
    return context
  }
  const [guest, member, administrator, secondDevice] = await Promise.all([
    session(null, 390), session(cookie, 390), session(adminCookie, 1366), session(cookie, 820)
  ])
  const home = await guest.newPage()
  const student = await member.newPage()
  const admin = await administrator.newPage()
  const second = await secondDevice.newPage()
  const errors = []
  for (const page of [home, student, admin, second]) page.on('pageerror', error => errors.push(error.message))
  try {
    const response = await guest.request.get(appOrigin)
    const html = await response.text()
    assert.match(html, /<h1[^>]*>雅思写作 AI 批改/)
    assert.match(html, /SoftwareApplication/)
    assert.match(html, /Some cities are investing in public buses/)
    const seo = await (await guest.request.get(appOrigin + '/sitemap.xml')).text()
    assert.match(seo, /<loc>https:\/\/www\.ieltswriting\.online\/privacy<\/loc>/)
    assert.doesNotMatch(seo, /\/ielts\/past-papers|\/result|\/admin/)
    const calls = []
    home.on('request', request => { if (request.url().includes('/api/')) calls.push(request.url()) })
    await home.goto(appOrigin)
    await home.getByRole('textbox', { name: '示例作文（只读）' }).waitFor()
    assert.equal(await home.getByRole('textbox', { name: '示例作文（只读）' }).getAttribute('readonly'), '')
    await home.getByRole('tab', { name: '写作界面' }).focus()
    await home.keyboard.press('ArrowRight')
    await home.getByRole('tab', { name: '批改报告', selected: true }).waitFor()
    await home.getByRole('button', { name: '查看完整评价' }).click()
    await home.getByRole('dialog', { name: '总体评价' }).waitFor()
    await home.keyboard.press('Escape')
    assert.equal(await home.getByRole('button', { name: /评分详情/ }).count(), 4)
    await home.locator('button[data-annotation-ids]').click()
    await home.getByRole('dialog', { name: '原文批注' }).waitFor()
    assert.equal(await home.getByRole('button', { name: '应用修改' }).count(), 0)
    await home.keyboard.press('Escape')
    await home.getByRole('tab', { name: '修改示例' }).click()
    await home.getByText(/private car while using/).waitFor()
    const width = await home.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
    assert.equal(width[0], width[1])
    await home.screenshot({ path: join(output, 'homepage-demo-mobile.png'), fullPage: true })
    assert.ok(calls.every(url => !/\/api\/(ai|user)\//.test(url)), calls.join(','))
    assert.equal((await guest.request.post(appOrigin + '/api/user/announcements', { data: { action: 'claim', pathname: '/history' } })).status(), 401)

    await home.goto(appOrigin + '/register?invite=A9B8C7D6E5F4')
    await home.locator('[name="inviteCode"]').waitFor()
    assert.equal(await home.locator('[name="inviteCode"]').inputValue(), 'A9B8C7D6E5F4')
    await home.getByRole('button', { name: '显示密码' }).click()
    assert.equal(await home.locator('input[name="password"]').getAttribute('type'), 'text')
    await home.goto(appOrigin + '/login')
    await home.getByRole('button', { name: '显示密码' }).click()
    assert.equal(await home.locator('input[name="password"]').getAttribute('autocomplete'), 'current-password')
    await home.goto(appOrigin + '/forgot-password')
    await home.getByRole('heading', { name: '验证你的邮箱' }).waitFor()

    await admin.goto(appOrigin + '/admin/announcements')
    await admin.getByLabel('标题').fill('隔离公告验收')
    await admin.getByLabel('正文').fill('只在安全页面展示一次。')
    await admin.getByLabel('展示范围').selectOption('members')
    await admin.getByRole('button', { name: '预览', exact: true }).click()
    await admin.getByRole('dialog', { name: '隔离公告验收' }).waitFor()
    await admin.keyboard.press('Escape')
    await admin.getByRole('button', { name: '保存草稿' }).click()
    await admin.getByRole('button', { name: '发布公告' }).click()
    await admin.getByRole('button', { name: '确认', exact: true }).click()
    await admin.getByText('公告已发布。').waitFor()
    assert.equal((await member.request.get(appOrigin + '/api/admin/announcements')).status(), 403)
    const blocked = await member.request.post(appOrigin + '/api/user/announcements', { data: { action: 'claim', pathname: '/write/mock' } })
    assert.deepEqual(await blocked.json(), { announcement: null })
    assert.equal(fixture.summary().claimed, false)

    await student.goto(appOrigin + '/history')
    await student.getByRole('dialog', { name: '隔离公告验收' }).waitFor()
    await student.getByRole('button', { name: '知道了' }).click()
    await student.getByRole('dialog', { name: '隔离公告验收' }).waitFor({ state: 'hidden' })
    await second.goto(appOrigin + '/history')
    await second.getByRole('button', { name: '分享', exact: true }).waitFor()
    assert.equal(await second.getByRole('dialog', { name: '隔离公告验收' }).count(), 0)
    assert.equal(fixture.summary().read, true)

    await student.goto(appOrigin + '/result?id=' + recordId)
    await student.locator('[data-writing-overall]').waitFor()
    await student.getByRole('button', { name: '分享', exact: true }).click()
    await student.getByRole('menuitem', { name: '复制官网链接' }).click()
    assert.equal(await student.evaluate(() => navigator.clipboard.readText()), 'https://www.ieltswriting.online')
    await student.getByRole('button', { name: '分享', exact: true }).click()
    await student.getByRole('menuitem', { name: '生成成绩卡' }).click()
    const card = student.getByRole('dialog', { name: '写作成绩分享卡' })
    await card.waitFor()
    const downloading = student.waitForEvent('download')
    await card.getByRole('link', { name: '下载 PNG' }).click()
    const png = join(output, 'score-card.png')
    await (await downloading).saveAs(png)
    const runtime = process.env.MODULE09_QR_RUNTIME
    assert.ok(runtime, 'Set MODULE09_QR_RUNTIME to an isolated install containing pngjs and jsqr')
    const require = createRequire(resolve(runtime, 'package.json'))
    const { PNG } = require('pngjs')
    const data = PNG.sync.read(await readFile(png))
    assert.deepEqual([data.width, data.height], [1080, 1440])
    const decoded = require('jsqr')(new Uint8ClampedArray(data.data), data.width, data.height)
    assert.equal(decoded?.data, 'https://www.ieltswriting.online')
    await student.keyboard.press('Escape')
    await student.goto(appOrigin + '/analytics?range=all')
    await student.getByRole('heading', { name: /写作分项/ }).waitFor()
    await student.getByRole('button', { name: '分享', exact: true }).click()
    await student.getByRole('menuitem', { name: '分享 Task 2 趋势' }).click()
    const trend = student.getByRole('dialog', { name: '写作趋势分享卡' })
    await trend.waitFor()
    const trendDownload = student.waitForEvent('download')
    await trend.getByRole('link', { name: '下载 PNG' }).click()
    const trendPath = join(output, 'trend-card.png')
    await (await trendDownload).saveAs(trendPath)
    const trendImage = PNG.sync.read(await readFile(trendPath))
    assert.deepEqual([trendImage.width, trendImage.height], [1080, 1440])
    const decodedTrend = require('jsqr')(new Uint8ClampedArray(trendImage.data), trendImage.width, trendImage.height)
    assert.equal(decodedTrend?.data, decoded.data)
    await student.keyboard.press('Escape')

    const thread = '/api/admin/feedback/' + ticket.id + '/thread'
    assert.equal((await member.request.get(appOrigin + thread)).status(), 403)
    const overview = await administrator.request.get(appOrigin + '/api/admin/feedback?page=1&limit=20')
    assert.equal(overview.status(), 200)
    assert.equal((await overview.json()).items[0]?.subject, ticket.subject)
    const feedbackPage = await admin.goto(appOrigin + '/admin/feedback')
    assert.equal(feedbackPage.status(), 200)
    await admin.getByRole('heading', { name: '用户反馈', exact: true }).waitFor({ timeout: 4000 })
    await admin.getByRole('row').filter({ hasText: ticket.subject }).waitFor({ timeout: 6000 }).catch(async (error) => {
      throw new Error(`${error.message}\n${await admin.locator('body').innerText()}\n${errors.join('\n')}`)
    })
    await admin.getByRole('row').filter({ hasText: ticket.subject }).getByRole('button', { name: '查看与处理' }).click({ timeout: 6000 })

    const adminThread = admin.getByRole('region', { name: '处理时间线' })
    await adminThread.getByLabel('回复', { exact: true }).fill('请补充你的浏览器版本。')
    await adminThread.getByLabel('处理状态').selectOption('awaiting_user')
    await adminThread.getByRole('button', { name: '发送回复' }).click()
    await adminThread.getByText('请补充你的浏览器版本。').waitFor()

    await student.goto(appOrigin + '/support')
    await student.getByRole('button', { name: /练习页面问题/ }).click()
    const ownThread = student.getByRole('region', { name: '处理时间线' })
    await ownThread.getByText('请补充你的浏览器版本。').waitFor()
    await ownThread.getByLabel('回复', { exact: true }).fill('Chromium 隔离测试。')
    await ownThread.getByRole('button', { name: '发送回复' }).click()
    await ownThread.getByText('Chromium 隔离测试。').waitFor()
    const closing = await administrator.request.post(appOrigin + thread, {
      data: { eventId: crypto.randomUUID(), status: 'resolved', message: '已处理。' }
    })
    assert.equal(closing.status(), 200)
    assert.deepEqual(fixture.summary(), { claimed: true, read: true, eventCount: 3, status: 'resolved' })
    assert.deepEqual(errors, [])
    return { publicDemo: true, authForms: true, announcements: fixture.summary(),
      scoreCard: { width: data.width, height: data.height, qr: decoded.data },
      trendCard: { width: trendImage.width, height: trendImage.height, qr: decodedTrend.data }, userAndAdminThread: true }
  } finally { await Promise.all([guest.close(), member.close(), administrator.close(), secondDevice.close()]) }
}
