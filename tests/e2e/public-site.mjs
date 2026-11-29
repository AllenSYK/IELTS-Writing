import assert from 'node:assert/strict'
import { request } from 'node:http'
import { chromium } from 'playwright'

const base = process.env.PUBLIC_SITE_TEST_URL || 'http://127.0.0.1:39119'
const origin = 'https://www.ieltswriting.online'
const guides = ['/resources/task-1', '/resources/task-2', '/resources/mock-test',
  '/resources/scoring', '/resources/feedback-example', '/resources/about']
const paths = ['/', '/pricing', '/terms', '/privacy']

async function fetchLocal(path, options) {
  return fetch(base + path, { redirect: 'manual', signal: AbortSignal.timeout(15_000), ...options })
}

const apex = await new Promise((resolve, reject) => {
  const req = request(base + '/resources/task-1?ref=canonical', { headers: { Host: 'ieltswriting.online' } }, (res) => {
    res.resume()
    resolve(res)
  })
  req.on('error', reject)
  req.end()
})
assert.equal(apex.statusCode, 308)
assert.equal(apex.headers.location, origin + '/resources/task-1?ref=canonical')

const sitemap = await fetchLocal('/sitemap.xml')
assert.equal(sitemap.status, 200)
assert.match(sitemap.headers.get('content-type'), /xml/)
const discoveryPaths = Array.from((await sitemap.text()).matchAll(/<loc>(.*?)<\/loc>/g), ([, url]) => url)
assert.deepEqual(discoveryPaths, paths.map((path) => origin + path))

const robots = await fetchLocal('/robots.txt')
assert.equal(robots.status, 200)
assert.match(robots.headers.get('content-type'), /text\/plain/)
const rules = (await robots.text()).trim().split(/\r?\n\r?\n/)
assert.equal(rules.length, 2)
const [searchRules, sitemapHint] = rules
assert.ok(searchRules.includes('User-Agent: *'))
for (const bot of ['Googlebot', 'Bingbot', 'Baiduspider', 'OAI-SearchBot', 'Claude-SearchBot', 'Kimi-SearchBot', 'Kimi-User']) {
  assert.ok(searchRules.includes('User-Agent: ' + bot))
  const responses = await Promise.all(paths.map(async (path) => {
    const res = await fetchLocal(path, { headers: { 'User-Agent': bot } })
    return [path, res, await res.text()]
  }))
  for (const [path, res, html] of responses) {
    assert.equal(res.status, 200, `${bot}: ${path}`)
    assert.equal(res.headers.get('x-robots-tag'), null, `${bot}: ${path}`)
    assert.ok(html.includes('<h1'), `${bot}: missing server-rendered H1 on ${path}`)
    const head = html.split('</head>')[0]
    const canonical = head.match(/rel="canonical" href="([^"]+)"/)?.[1]
    const ogUrl = head.match(/property="og:url" content="([^"]+)"/)?.[1]
    assert.equal(canonical && new URL(canonical).href, origin + path, `${bot}: canonical on ${path}`)
    if (path === '/' || path === '/pricing') assert.equal(ogUrl && new URL(ogUrl).href, origin + path, `${bot}: OG URL on ${path}`)
    assert.match(head, /<title>[^<]+<\/title>/)
    assert.match(head, /<meta name="description" content="[^"]+"/)
  }
}

assert.match(searchRules, /Allow: \/\nDisallow: \/api\nDisallow: \/dev/)
assert.doesNotMatch(searchRules, /^Disallow: \/$/m)
assert.equal(sitemapHint, `Sitemap: ${origin}/sitemap.xml`)

for (const path of ['/login', '/register', '/practice', '/write/mock', '/history', '/result', '/study-plan',
  '/study-plan/errors', '/admin', '/api/user/writing-records/list', '/pricing/essay-review']) {
  const res = await fetchLocal(path)
  assert.equal(res.headers.get('x-robots-tag'), 'noindex', path)
  if (['/practice', '/write/mock', '/history', '/result', '/study-plan', '/study-plan/errors', '/admin'].includes(path)) {
    assert.equal(res.status, 307, path)
    assert.match(res.headers.get('location'), /\/login/)
  }
  if (path.startsWith('/api/')) assert.equal(res.status, 401)
}

for (const path of ['/resources', ...guides]) {
  const retired = await fetchLocal(path)
  assert.equal(retired.status, 307, path)
  assert.equal(retired.headers.get('location'), '/')
}
assert.equal((await fetchLocal('/resources/unknown-guide')).status, 404)
const image = await fetchLocal('/brand/kongyumeng-logo.png')
assert.equal(image.status, 200)
assert.match(image.headers.get('content-type'), /image\/png/)
await image.arrayBuffer()

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })

try {
  const noJs = await browser.newContext({ javaScriptEnabled: false })
  const staticPage = await noJs.newPage()
  await staticPage.goto(base + '/')
  for (const text of ['雅思写作 AI 批改', '从写作到批改', '常见问题']) {
    assert.ok(await staticPage.getByRole('heading', { name: new RegExp(text) }).first().isVisible(), `no-JS heading: ${text}`)
  }
  assert.ok(await staticPage.getByRole('textbox', { name: '示例作文（只读）' }).isVisible())
  await staticPage.getByText('AI 批改会提供什么反馈？', { exact: true }).click()
  assert.ok(await staticPage.getByText(/每篇作答可查看模拟总分/).isVisible())
  assert.equal(await staticPage.locator('a[href^="/resources"]').count(), 0)
  await noJs.close()

  const page = await browser.newPage({ colorScheme: 'light' })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  for (const [width, height] of [[1440, 900], [768, 1024], [390, 844], [320, 740]]) {
    await page.setViewportSize({ width, height })
    await page.goto(base + '/')
    assert.equal(await page.locator('h1').count(), 1, `viewport ${width}`)
    assert.ok(await page.getByRole('link', { name: '开始写作练习' }).isVisible())
    assert.ok(await page.evaluate(() => {
      const frame = document.querySelector('.app-route-root')
      return frame.scrollWidth <= frame.clientWidth
    }), `horizontal overflow at ${width}px`)
  }

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(base + '/')
  await page.keyboard.press('Tab')
  assert.equal(await page.locator(':focus').innerText(), '跳至正文')
  await page.keyboard.press('Enter')
  assert.equal(await page.locator(':focus').getAttribute('id'), 'main-content')
  await page.keyboard.press('Tab')
  assert.equal(await page.locator(':focus').innerText(), '开始写作练习')

  const schema = await page.locator('script[type="application/ld+json"]').textContent()
  const graph = JSON.parse(schema)['@graph']
  const organization = graph.find((node) => node['@type'] === 'Organization')
  const website = graph.find((node) => node['@type'] === 'WebSite')
  const application = graph.find((node) => node['@type'].includes('SoftwareApplication'))
  assert.equal(website.publisher['@id'], organization['@id'])
  assert.equal(application.publisher['@id'], organization['@id'])
  assert.equal(application.screenshot, undefined)

  const theme = page.getByRole('button', { name: '深色模式' })
  const hero = page.locator('main > section').first()
  const background = () => hero.evaluate((node) => getComputedStyle(node).backgroundColor)
  const lightBackground = await background()
  await theme.click()
  assert.equal(await theme.getAttribute('aria-pressed'), 'true')
  const darkBackground = await background()
  assert.notEqual(darkBackground, lightBackground)
  await page.reload()
  assert.equal(await theme.getAttribute('aria-pressed'), 'true')
  assert.equal(await background(), darkBackground)
  await page.emulateMedia({ colorScheme: 'dark' })
  await theme.click()
  assert.equal(await background(), lightBackground)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await page.locator('canvas').count(), 0)
  await page.getByRole('tab', { name: '批改报告' }).click()
  await page.getByRole('button', { name: '查看完整评价' }).click()
  await page.getByRole('dialog', { name: '总体评价' }).waitFor()
  await page.keyboard.press('Escape')

  await page.goto(base + '/')
  await page.getByRole('link', { name: '开始写作练习' }).click()
  await page.waitForURL('**/login?next=%2Fpractice')
  assert.deepEqual(errors, [])
  console.log('Public homepage, pricing and retired guides passed HTTP, crawl, no-JS, responsive, structured data, theme, read-only report interaction and login checks.')
} finally {
  await browser.close()
}
