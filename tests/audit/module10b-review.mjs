import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'

export async function captureReleaseReview({ appOrigin, cookie, adminCookie, writer, recordId, output }) {
  const browser = await chromium.launch({ channel: 'chrome' })
  const version = browser.version()
  const captures = []
  const failures = []
  const account = { public: null, member: cookie, admin: adminCookie }
  const routes = {
    public: ['/', '/login', '/register', '/pricing', '/support', '/terms', '/privacy', '/admin/login'],
    member: ['/practice', '/practice/upload', '/ielts/past-papers', writer,
      '/write/mock?studyPlanTaskId=' + new URL(writer, appOrigin).searchParams.get('studyPlanTaskId'),
      '/result?id=' + recordId, '/history', '/study-plan', '/study-plan/errors', '/study-plan/errors/skills',
      '/analytics', '/billing', '/billing/invitations', '/support', '/settings'],
    admin: ['/admin', '/admin/users', '/admin/settings', '/admin/models', '/admin/models/quota',
      '/admin/memberships', '/admin/memberships/payments', '/admin/learning', '/admin/announcements',
      '/admin/invitations', '/admin/feedback', '/admin/licenses', '/admin/bindings', '/admin/past-papers',
      '/admin/past-papers/intake', '/admin/past-papers/features', '/admin/past-papers/' + recordId + '/edit']
  }
  await mkdir(join(output, 'pages'), { recursive: true })
  try {
    for (const [device, viewport, colorScheme] of [
      ['desktop', { width: 1440, height: 900 }, 'light'],
      ['mobile', { width: 390, height: 844 }, 'dark']
    ]) {
      for (const [scope, paths] of Object.entries(routes)) {
        const context = await browser.newContext({
          viewport, colorScheme, locale: 'zh-CN', timezoneId: 'Europe/London',
          ...(scope === 'member' ? { recordVideo: { dir: join(output, 'video'), size: viewport } } : {})
        })
        if (account[scope]) {
          await context.addCookies([{ name: 'sb-127-auth-token', value: account[scope], url: appOrigin }])
        }
        const page = await context.newPage()
        page.on('pageerror', error => failures.push({ page: new URL(page.url()).pathname, message: error.message }))
        for (const [index, path] of paths.entries()) {
          try {
            const response = await page.goto(appOrigin + path, { waitUntil: 'load', timeout: 12000 })
            await page.evaluate(async () => {
              await document.fonts.ready
              await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
            })
            const file = [device, scope, String(index + 1).padStart(2, '0')].join('-') + '.png'
            await page.screenshot({ path: join(output, 'pages', file), animations: 'disabled', timeout: 8000 })
            const info = await page.evaluate(() => ({
              heading: document.querySelector('h1')?.textContent?.trim() || null,
              overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
              colorScheme: getComputedStyle(document.documentElement).colorScheme,
            }))
            captures.push({ device, scope, requested: path.split('?')[0], reached: new URL(page.url()).pathname,
              status: response?.status(), file, ...info })
          } catch (error) {
            failures.push({ device, page: path.split('?')[0], message: String(error.message).split('\n')[0] })
          }
        }
        await context.close()
        const video = await page.video()?.path()
        if (video) captures.push({ device, scope, video: video.split('/').at(-1) })
      }
    }
  } finally {
    await browser.close()
  }
  return { browser: version, scope: 'local fixture pages; inspect captures and endpoint results separately', captures, failures }
}
