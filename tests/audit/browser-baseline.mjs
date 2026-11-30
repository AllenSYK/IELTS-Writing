import { verifyModule09, websiteFixture } from './module09-browser.mjs'
import assert from 'node:assert/strict'
import { createHmac, createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { basename, join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { questionBankFixture, verifyModule04 } from './module04-browser.mjs'
import { scoringFixture, verifyModule05 } from './module05-browser.mjs'
import { writingSkillsFixture, verifyModule06 } from './module06-browser.mjs'
import { adaptiveFixture, verifyModule07 } from './module07-browser.mjs'
import { membershipFixture, verifyModule08 } from './module08-browser.mjs'
import { memberQuotaFixture, verifyQuotaSidebar } from './module03-browser.mjs'

const dbPort = Number(process.env.IELTS_BROWSER_DB_PORT || 47330)
const appPort = dbPort + 1
const appOrigin = 'http://127.0.0.1:' + appPort
const dbOrigin = 'http://127.0.0.1:' + dbPort
const output = process.argv[2]
const expected = process.argv[3]
assert.ok(output, 'Pass an artifact directory and optionally the baseline PNG directory.')
if (expected) assert.notEqual(resolve(output, 'task1'), resolve(expected), 'Capture and comparison directories must differ.')
assert.ok(!(await readdir('.')).some((file) => file === '.env' || (file.startsWith('.env.') && file !== '.env.example')),
  'Run in an isolated copy built with the loopback fixture configuration.')

const fixtures = JSON.parse(await readFile(new URL('./task1-fixtures.json', import.meta.url), 'utf8'))
const module01 = process.env.MODULE01_BROWSER === '1' || process.env.MODULE01_ONLY === '1'
const v5Stage = process.env.MODULE10C_V5_STAGE
const v4Stage = process.env.MODULE10C_V4_STAGE
const visual10c = process.env.MODULE10C_VISUAL === '1'
const review = process.env.MODULE10B_REVIEW === '1'
const module09 = Boolean(v4Stage) || visual10c || review || process.env.MODULE09_ONLY === '1'
const module08 = Boolean(v4Stage) || visual10c || process.env.MODULE08_ONLY === '1'
const module07 = module09 || process.env.MODULE07_ONLY === '1' || process.env.MODULE07_BROWSER === '1'
const module06Ai = process.env.MODULE06_AI === '1'
const module06 = ['E', 'all'].includes(v4Stage) || process.env.MODULE06_ONLY === '1' || process.env.MODULE06_BROWSER === '1'
const module05 = process.env.MODULE05_ONLY === '1' || process.env.MODULE05_BROWSER === '1'
const module04 = process.env.MODULE04_BROWSER === '1' || process.env.MODULE04_ONLY === '1'
const idleMs = Number(process.env.MODULE10_IDLE_MS || 0)
assert.ok(Number.isSafeInteger(idleMs) && idleMs >= 0 && idleMs <= 15 * 60_000, 'Set a freeze duration below the Task 1 timer.')
const questions = new Map(fixtures.map(({ question }) => [question.id, question]))
const actor = { id: '8fb7738d-2286-4435-8fb7-7a679c8ed228', email: 'audit@example.invalid', role: 'authenticated', aud: 'authenticated' }
const adminActor = { ...actor, id: '00000000-0000-4000-8000-000000000047', email: 'fixture-admin@example.invalid' }
const membership = membershipFixture(actor, adminActor)
const website = websiteFixture(actor, adminActor)
const intakeFixture = questionBankFixture(fixtures, actor.id)
const recordId = 'd004f33c-a7bb-4863-95b9-321b31421dc8'
const adaptive = adaptiveFixture(actor.id)
const skillFixture = writingSkillsFixture(actor.id, adminActor.id, recordId)
const recordDate = '2026-11-27T12:00:00Z'
const essay = 'The table compares travel habits across five cities.'
const evaluation = { overallBand: '6.5', bandEstimate: '6.5', summary: 'Audit fixture feedback.', criteria: {} }
const sampleRecord = {
  id: recordId, user_id: actor.id, task_type: 'task1', submitted_at: recordDate, processing_status: 'complete',
  original_essay: essay, evaluation, record_data: {
    id: recordId, ownerUserId: actor.id, taskType: 'task1', title: 'Audit fixture report', submittedAt: recordDate,
    prompt: fixtures[0].question.promptLead, essay, evaluation, durationSeconds: 1200, wordCount: 9,
    questionId: fixtures[0].question.id, questionType: fixtures[0].question.questionType, chartSpec: fixtures[0].question.chartSpec
  }
}
const record = module05 || module09 ? scoringFixture(sampleRecord) : sampleRecord
const expiry = Math.floor(Date.now() / 1000) + 3600
const date = new Date(expiry * 1000).toISOString()
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const claims = [encode({ alg: 'HS256', typ: 'JWT' }), encode({ ...actor, sub: actor.id, session_id: '00000000-0000-4000-8000-000000000093', exp: expiry })].join('.')
const token = claims + '.' + createHmac('sha256', 'local-fixture-only').update(claims).digest('base64url')
const cookie = 'base64-' + encode({ access_token: token, refresh_token: 'fixture', expires_at: expiry, user: actor })
const adminClaims = [encode({ alg: 'HS256', typ: 'JWT' }), encode({ ...adminActor, sub: adminActor.id, session_id: '00000000-0000-4000-8000-000000000094', exp: expiry })].join('.')
const adminToken = adminClaims + '.' + createHmac('sha256', 'local-fixture-only').update(adminClaims).digest('base64url')
const adminCookie = 'base64-' + encode({ access_token: adminToken, refresh_token: 'fixture', expires_at: expiry, user: adminActor })

const dbRequests = []
const draftWrites = []
const fixture = createServer(async (request, response) => {
  const url = new URL(request.url, dbOrigin)
  const resource = url.pathname.replace('/rest/v1/', '')
  const single = request.headers.accept?.includes('vnd.pgrst.object')
  dbRequests.push([request.method, resource])
  const send = (value, status = 200) => {
    response.writeHead(status, {
      'content-type': 'application/json',
      'content-range': Array.isArray(value) && value.length ? '0-' + (value.length - 1) + '/' + value.length : '*/0',
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': 'GET,POST,HEAD,OPTIONS'
    })
    response.end(request.method === 'HEAD' ? undefined : JSON.stringify(value))
  }
  const row = (value) => send(single ? value : value ? [value] : [])
  if (module01 && url.pathname === '/stalled-body') {
    response.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' })
    response.write('{"success":true,"items":[')
    return
  }
  if (request.method === 'OPTIONS') return send(null, 204)
  if (url.pathname === '/auth/v1/user') {
    if ((module04 || module06 || module08 || module09) && request.headers.authorization === 'Bearer ' + adminToken) return send(adminActor)
    return request.headers.authorization === 'Bearer ' + token ? send(actor) : send({}, 401)
  }
  if (module09 && await website.handle(resource, request, url, send, row)) return
  const useMembershipFixture = module08
    && (!(visual10c || v4Stage) || !['rpc/get_membership_access_state', 'rpc/get_web_license_access_state', 'rpc/ai_quota_snapshot'].includes(resource))
    && (!v4Stage || resource !== 'rpc/list_recent_writing_record_summaries')
  if (useMembershipFixture && await membership.handle(resource, request, url, send, row)) return
  if (module07 && await adaptive.handle(resource, request, url, send)) return
  if (!module07 && ['rpc/adaptive_learning_context','rpc/adaptive_learning_task'].includes(resource)) return send({ code: 'PGRST202' }, 404)
  if (module04 && await intakeFixture.handle(resource, request, url, send, row)) return
  if (module06 && await skillFixture.handle(resource, request, url, send, row)) return
  if (module06Ai) {
    if (resource === 'rpc/ai_quota_open') return send({ state: 'legacy' })
    if (['rpc/ai_resolve_model', 'rpc/ai_begin_call'].includes(resource)) return send({ code: 'PGRST202' }, 404)
    if (url.pathname === '/v1/chat/completions') {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks))
      assert.equal(body.stream, false)
      const data = JSON.parse(body.messages[1].content)
      assert.equal(data.source.questionType, 'line_chart')
      assert.match(data.answer, /Tokyo/)
      return send({ choices: [{ message: { content: JSON.stringify({
        coverage: 'meets', quote: data.answer,
        feedback: '有效概述整体变化和主要差异。', example: data.answer
      }) } }] })
    }
  }
  if (resource === 'rpc/ai_quota_snapshot') return send((visual10c || v4Stage || process.env.MODULE03_BROWSER === '1' || process.env.MODULE03_ONLY === '1') ? memberQuotaFixture : { state: 'legacy' })
  if (resource === 'rpc/get_membership_access_state' || module07 && resource === 'rpc/get_web_license_access_state') {
    let identity = actor
    if (module04 || module06 || module09) {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const query = JSON.parse(Buffer.concat(chunks))
      if (query.p_user_id === adminActor.id) identity = adminActor
    }
    return row({
      profile_id: identity.id, profile_email: identity.email, profile_display_name: 'Audit',
      profile_role: identity === adminActor ? 'admin' : 'user', profile_license_status: 'active', profile_license_expires_at: date,
      activation_id: identity.id, activation_license_id: identity.id, activation_email: identity.email,
      activation_activated_at: '2026-11-01T00:00:00Z', activation_expires_at: date,
      activation_status: 'active', license_id: identity.id,
      license_plan: 'standard', license_status: 'active', license_expires_at: date, activation_source: 'admin_grant'
    })
  }
  if (resource === 'user_agreements') {
    return send([{ agreement_type: 'privacy', agreement_version: '2026-11-03', accepted_at: '2026-11-03T00:00:00Z' }])
  }
  if (resource === 'rpc/start_legacy_writing_task') {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const input = JSON.parse(Buffer.concat(chunks))
    assert.equal(input.p_user_id, actor.id)
    assert.ok(questions.has(input.p_task_id))
    return send(true)
  }
  if (resource === 'study_plan_tasks') {
    const id = url.searchParams.get('id')?.slice(3)
    const question = questions.get(id)
    return row(question ? {
      id, task_type: 'task1', writing_mode: 'task1', question_id: id,
      question_source: 'question_bank', status: 'in_progress', training_reason: { timed: true },
      assigned_questions: { task1: { actual: 'question_bank', question } }
    } : null)
  }
  if ((module05 || module09) && resource === 'rpc/list_recent_writing_record_summaries') {
    return send([{ id: recordId, title: record.record_data.title, task_type: 'task1',
      submitted_at: recordDate, processing_status: 'complete',
      evaluation: { ...record.evaluation, questionTypes: [record.record_data.questionType] } }])
  }
  if (module05 && resource === 'writing_records' && request.method === 'POST') {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    return row(JSON.parse(Buffer.concat(chunks)))
  }
  if (resource === 'writing_records' && url.searchParams.get('id') === 'eq.' + recordId) return row(record)
  if (resource === 'rpc/sync_writing_draft') {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const data = JSON.parse(Buffer.concat(chunks))
    draftWrites.push(data)
    return send({ revision: draftWrites.length, updated_at: new Date().toISOString() })
  }
  return row(null)
})

fixture.listen(dbPort, '127.0.0.1')
await once(fixture, 'listening')
const devRuntime = module06Ai || process.env.MODULE10C_V4_DEV === '1'
const runtimeArgs = devRuntime ? ['dev', '--webpack'] : ['start']
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', ...runtimeArgs, '--hostname', '127.0.0.1', '--port', String(appPort)], {
  // Use a build made with the same local URL. Run from a sandbox copy without .env files.
  env: { PATH: process.env.PATH, NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_SUPABASE_URL: dbOrigin,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'local-fixture-anon', SUPABASE_SERVICE_ROLE_KEY: 'local-fixture-service',
    ...(module08 ? { MEMBERSHIP_TEST_PAYMENTS: 'true', STRIPE_SECRET_KEY: 'sk_test_fixture_only', STRIPE_ACCOUNT_ID: 'acct_loopback' } : {}),
    IELTS_DESIGN_PREVIEW: module01 || visual10c || v4Stage || v5Stage ? '1' : '',
    ...(module06Ai ? { AI_PROVIDER: 'qwen', AI_BASE_URL: dbOrigin + '/v1', AI_API_KEY: 'module06-loopback',
      AI_GATEWAY_LOCAL_TEST: '1' } : {}) },
  stdio: ['ignore', 'pipe', 'pipe']
})
let serverLog = ''
for (const stream of [app.stdout, app.stderr]) stream.on('data', (chunk) => { serverLog += chunk })
let browser

const report = { pages: [], transitions: [], lifecycle: null, dialog: null, charts: [], differences: [], errors: [] }
const sha = (data) => createHash('sha256').update(data).digest('hex')
const frames = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))

async function open(viewport, authenticated = true) {
  const context = await browser.newContext({ viewport, locale: 'zh-CN', timezoneId: 'Europe/London',
    colorScheme: 'light', reducedMotion: 'reduce', deviceScaleFactor: 1 })
  if (authenticated) await context.addCookies([{ name: 'sb-127-auth-token', value: cookie, url: appOrigin }])
  await context.addInitScript(() => {
    window.auditLcp = null
    if (PerformanceObserver.supportedEntryTypes.includes('largest-contentful-paint')) {
      new PerformanceObserver((list) => {
        window.auditLcp = list.getEntries().at(-1).startTime
      }).observe({ type: 'largest-contentful-paint', buffered: true })
    }
  })
  const page = await context.newPage()
  const network = { count: 0, paths: [], failed: [] }
  page.on('request', (request) => {
    network.count += 1
    if (request.resourceType() === 'fetch' || request.resourceType() === 'xhr') network.paths.push(new URL(request.url()).pathname)
  })
  page.on('response', (response) => {
    if (response.status() >= 400) network.failed.push(response.status() + ' ' + new URL(response.url()).pathname)
  })
  page.on('pageerror', (error) => report.errors.push(error.message))
  page.on('console', (message) => {
    if (['warning', 'error'].includes(message.type())) report.errors.push(message.type() + ': ' + message.text())
  })
  return { context, page, network }
}

const desktop = { width: 1440, height: 900 }
const mobile = { width: 390, height: 844 }
const writer = '/write/task1?studyPlanTaskId=' + fixtures[0].question.id
const timed = (t) => Math.round(performance.now() - t)

try {
  for (let attempt = 0; attempt < (devRuntime ? 120 : 50); attempt++) {
    try {
      if ((await fetch(appOrigin + '/robots.txt', { signal: AbortSignal.timeout(1000) })).ok) break
    } catch {}
    assert.ok(app.exitCode === null && attempt < (devRuntime ? 119 : 49), 'Local production build did not start')
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  if (v5Stage) {
    const { verifyV5Stage } = await import('./module10c-v5-browser.mjs')
    report.module10cV5 = await verifyV5Stage({ stage: v5Stage, appOrigin, cookie, output, baseline: process.env.MODULE10C_V5_HOMEPAGE_BASELINE })
  } else if (v4Stage) {
    const { verifyV4Stage } = await import('./module10c-v4-browser.mjs')
    report.module10cV4 = await verifyV4Stage({ stage: v4Stage, appOrigin, cookie, adminCookie, writer, recordId, output })
  } else if (visual10c) {
    const { capture10c } = await import('./module10c-browser.mjs')
    report.module10c = await capture10c({ appOrigin, cookie, adminCookie, writer, recordId, output })
  } else if (review) {
    const { captureReleaseReview } = await import('./module10b-review.mjs')
    report.visualReview = await captureReleaseReview({ appOrigin, cookie, adminCookie, writer, recordId, output })
    console.log('Captured ' + report.visualReview.captures.filter(item => item.file).length + ' local page screenshots.')
  } else if (module09) {
    await mkdir(output, { recursive: true })
    browser = await chromium.launch()
    report.module09 = await verifyModule09({ browser, appOrigin, cookie, adminCookie, output, fixture: website, recordId })
    console.log('Verified module 09 public demo, auth forms, announcements, score PNG and feedback threads.')
  } else if (module08) {
    await mkdir(output, { recursive: true })
    browser = await chromium.launch()
    report.module08 = await verifyModule08({ browser, appOrigin, cookie, adminCookie, output, fixture: membership })
    console.log('Verified module 08 purchase, proof review, membership center and invitations.')
  } else if (process.env.MODULE07_ONLY === '1') {
    await mkdir(output, { recursive: true })
    browser = await chromium.launch()
    report.module07 = await verifyModule07({ browser, appOrigin, cookie, output, adaptive })
    console.log('Verified module 07 planning and analytics.')
  } else if (process.env.MODULE06_ONLY === '1') {
    await mkdir(output, { recursive: true })
    browser = await chromium.launch()
    report.module06 = await verifyModule06({ browser, appOrigin, cookie, output, recordId, adminCookie, exerciseAi: module06Ai })
  } else if (process.env.MODULE05_ONLY === '1') {
    await mkdir(output, { recursive: true })
    browser = await chromium.launch()
    report.module05 = await verifyModule05({ browser, appOrigin, cookie, output, record })
  } else if (process.env.MODULE04_ONLY === '1') {
    browser = await chromium.launch()
    report.module04 = await verifyModule04({ browser, appOrigin, cookie, adminCookie, fixture: intakeFixture })
  } else if (process.env.MODULE03_ONLY === '1') {
    await mkdir(output, { recursive: true })
    browser = await chromium.launch()
    report.module03 = await verifyQuotaSidebar({ browser, appOrigin, cookie, output })
  } else if (process.env.MODULE01_ONLY === '1') {
    const { verifyModule01 } = await import('./module01-browser.mjs')
    report.module01 = await verifyModule01({ appOrigin, dbOrigin, output, cookie, writer })
  } else if (idleMs) {
    browser = await chromium.launch({ channel: 'chrome' })
    const { context, page } = await open(desktop)
    await page.goto(appOrigin + writer)
    const editor = page.getByRole('textbox', { name: 'task1 writing editor' })
    const timer = page.locator('.exam-timer')
    const seconds = async () => (await timer.innerText()).trim().split(':').map(Number)
      .reduce((total, value) => 60 * total + value, 0)
    const session = await context.newCDPSession(page)
    const essay = 'The offline audit draft survives a real browser freeze.'
    await timer.waitFor()
    await context.setOffline(true)
    await editor.fill(essay)
    const before = await seconds()
    const started = performance.now()
    await session.send('Page.setWebLifecycleState', { state: 'frozen' })
    console.log(`Freezing Chrome for ${idleMs} ms with the network offline.`)
    await new Promise(resolve => setTimeout(resolve, idleMs))
    await session.send('Page.setWebLifecycleState', { state: 'active' })
    const frozenForMs = timed(started)
    assert.equal(await editor.inputValue(), essay)
    const after = before - Math.floor(frozenForMs / 1000)
    await page.waitForFunction(expected => {
      const text = document.querySelector('.exam-timer')?.textContent?.trim()
      const remaining = text?.split(':').map(Number).reduce((total, value) => 60 * total + value, 0)
      return remaining >= Math.max(0, expected - 5) && remaining <= expected + 2
    }, after)
    const writesBeforeReconnect = draftWrites.length
    await context.setOffline(false)
    const updatedEssay = essay + ' Editing resumes after reconnection.'
    await editor.fill(updatedEssay)
    const deadline = Date.now() + 20_000
    while (!draftWrites.slice(writesBeforeReconnect).some(draft => JSON.stringify(draft).includes(updatedEssay))) {
      assert.ok(Date.now() < deadline, 'No draft persisted after reconnecting')
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    report.lifecycle = { browser: browser.version(), frozenForMs, timerBefore: before, timerAfter: await seconds(),
      draftPreserved: true, draftSavedAfterReconnect: true }
    console.log('Verified real Chrome freeze, countdown, draft and reconnect.')
    await context.close()
  } else {
  if (process.env.AUDIT_PUBLIC_SMOKE === '1') {
    const publicTest = spawn(process.execPath, ['tests/e2e/public-site.mjs'], {
      env: { ...process.env, PUBLIC_SITE_TEST_URL: appOrigin }, stdio: 'inherit'
    })
    const [exitCode] = await once(publicTest, 'exit')
    report.publicSiteExitCode = exitCode
    assert.equal(exitCode, 0, 'Public site smoke check failed')
  }
  browser = await chromium.launch()
  report.platform = process.platform + '/' + process.arch
  report.browser = browser.version()
  await mkdir(join(output, 'task1'), { recursive: true })

  for (const [label, viewport] of [['desktop', desktop], ['mobile', mobile]]) {
    const { context, page } = await open(viewport)
    for (const { renderer, question } of fixtures) {
      const response = await page.goto(appOrigin + '/write/task1?studyPlanTaskId=' + question.id)
      assert.equal(response.status(), 200, question.id)
      const chart = page.locator('.task1-visual')
      const content = chart.locator('[data-renderer="' + renderer + '"]')
      try {
        await content.locator('svg, table').first().waitFor({ timeout: 8000 })
      } catch (error) {
        report.errors.push(question.id + ' ' + label + ': ' + (await page.locator('main, [role="alert"]').first().textContent({ timeout: 1000 }).catch(() => 'No main or alert')).slice(0, 500))
        throw error
      }
      await page.evaluate(() => document.fonts.ready)
      await frames(page)
      const scroll = chart.locator('.task1-visual-scroll-region')
      const layout = await scroll.evaluate((node) => ({
        viewport: node.clientWidth, content: node.scrollWidth, tabIndex: node.tabIndex,
        tableRows: node.querySelectorAll('tbody tr').length,
        svgCount: node.querySelectorAll('svg').length
      }))
      assert.ok(layout.viewport > 0)
      assert.equal(layout.tabIndex, layout.content > layout.viewport + 1 ? 0 : -1, question.id)
      assert.equal(await page.locator('.task1-chart-error').count(), 0, question.id)
      const name = question.id.replace(/^audit-/, '') + '-' + label + '.png'
      const path = join(output, 'task1', name)
      const screenshot = await chart.screenshot({ path, animations: 'disabled' })
      if (expected && sha(await readFile(join(expected, name))) !== sha(screenshot)) report.differences.push(name)
      if (layout.content > layout.viewport + 1) {
        await scroll.evaluate((node) => { node.scrollLeft = node.scrollWidth })
        await page.waitForFunction(() => document.querySelector('.task1-visual-scroll-shell').classList.contains('can-scroll-left'))
        assert.ok(await scroll.evaluate((node) => node.scrollLeft + node.clientWidth >= node.scrollWidth - 1))
      }
      report.charts.push({ file: basename(path), renderer, sha256: sha(screenshot), ...layout })
    }
    await context.close()
  }
  console.log('Captured ' + report.charts.length + ' Task 1 screenshots.')

  const routes = [
    ['/', 'main h1', false], ['/login', 'h1', false], ['/pricing', 'main h1', false],
    ['/practice', '.app-content', true], ['/ielts/past-papers', '.app-content', true],
    [writer, '[aria-label="task1 writing editor"]', true], ['/history', '.app-content', true],
    ['/result?id=' + recordId, '.result-score-value', true], ['/analytics', '.app-content', true], ['/study-plan', '.app-content', true],
    ['/study-plan/errors', '.app-content', true], ['/billing', '.app-content', true]
  ]
  for (const [path, selector, authenticated] of routes) {
    for (let sample = 1; sample <= 3; sample++) {
      const { context, page, network } = await open(desktop, authenticated)
      const start = performance.now()
      const from = dbRequests.length
      const response = await page.goto(appOrigin + path, { waitUntil: 'load' })
      await page.locator(selector).first().waitFor()
      await frames(page)
      const readyMs = timed(start)
      // Give initial API reads and prefetches a fixed measurement window.
      await page.waitForTimeout(1200)
      const metrics = await page.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0]
        const scripts = performance.getEntriesByType('resource').filter(({ name }) => name.includes('/_next/static/') && name.endsWith('.js'))
        return {
          ttfbMs: Math.round(nav.responseStart), loadMs: Math.round(nav.loadEventEnd),
          fcpMs: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0),
          lcpMs: Math.round(window.auditLcp ?? 0), scriptCount: scripts.length,
          scriptEncodedBytes: scripts.reduce((sum, script) => sum + script.encodedBodySize, 0)
        }
      })
      report.pages.push({ path, sample, code: response.status(), final: new URL(page.url()).pathname,
        readyMs, ...metrics, browserRequests: network.count, browserApi: network.paths.filter((path) => path.startsWith('/api/')),
        httpErrors: network.failed, fixtureRequests: dbRequests.slice(from) })
      await context.close()
    }
    console.log('Measured ' + path)
  }

  const { context, page, network } = await open(desktop)
  await page.goto(appOrigin + '/practice')
  await page.locator('.sidebar-nav a[href="/history"]').waitFor()
  const drafts = page.getByRole('button', { name: /草稿记录 查看尚未完成/ })
  const dialogStart = performance.now()
  await drafts.click()
  const dialog = page.getByRole('dialog', { name: '草稿记录' })
  await dialog.waitFor()
  await frames(page)
  const openMs = timed(dialogStart)
  const initialFocusInside = await dialog.evaluate((node) => node.contains(document.activeElement))
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  const focusRestored = await drafts.evaluate((node) => node === document.activeElement)
  report.dialog = { openMs, initialFocusInside, focusRestored, dismissesOnEscape: true }
  for (const route of ['/history', '/analytics', '/study-plan', '/practice', '/history']) {
    const start = performance.now()
    const before = network.count
    const timeOrigin = await page.evaluate(() => performance.timeOrigin)
    await page.locator('.sidebar-nav a[href="' + route + '"]').click()
    await page.waitForURL('**' + route)
    await page.locator('.sidebar-nav a[href="' + route + '"].is-active').waitFor()
    await frames(page)
    report.transitions.push({ route, ms: timed(start), requestsToPaint: network.count - before,
      sameDocument: timeOrigin === await page.evaluate(() => performance.timeOrigin) })
  }
  await page.goto(appOrigin + writer)
  const editor = page.getByRole('textbox', { name: 'task1 writing editor' })
  await editor.waitFor()
  const start = performance.now()
  await editor.fill('An audit draft stays in the editor.')
  await frames(page)
  const editMs = timed(start)
  const cdp = await context.newCDPSession(page)
  const writesBeforeFreeze = draftWrites.length
  const timer = page.locator('.exam-timer').first()
  const timerBefore = await timer.count() ? await timer.innerText() : null
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' })
  await new Promise((resolve) => setTimeout(resolve, 4000))
  await cdp.send('Page.setWebLifecycleState', { state: 'active' })
  const resume = performance.now()
  await frames(page)
  const resumeMs = timed(resume)
  assert.equal(await editor.inputValue(), 'An audit draft stays in the editor.')
  await page.waitForTimeout(1800)
  report.lifecycle = { editMs, freezeMs: 4000, resumeMs, textPreserved: true,
    timerBefore, timerAfter: timerBefore === null ? null : await timer.innerText(),
    draftWritesBefore: writesBeforeFreeze, draftWritesAfter: draftWrites.length }
  await context.close()
  assert.deepEqual(report.differences, [], 'Visual baseline differences')
  if (process.env.MODULE01_BROWSER === '1') {
    const { verifyModule01 } = await import('./module01-browser.mjs')
    report.module01 = await verifyModule01({ appOrigin, dbOrigin, output, cookie, writer })
  }
  if (module07) report.module07 = await verifyModule07({ browser, appOrigin, cookie, output, adaptive })
  if (module06) report.module06 = await verifyModule06({ browser, appOrigin, cookie, output, recordId, adminCookie, exerciseAi: module06Ai })
  if (module05) report.module05 = await verifyModule05({ browser, appOrigin, cookie, output, record })
  if (module04) report.module04 = await verifyModule04({ browser, appOrigin, cookie, adminCookie, fixture: intakeFixture })
  if (process.env.MODULE03_BROWSER === '1') report.module03 = await verifyQuotaSidebar({ browser, appOrigin, cookie, output })
  }
} finally {
  await mkdir(output, { recursive: true })
  report.errors = [...new Set(report.errors)]
  await writeFile(join(output, 'browser.json'), JSON.stringify(report, null, 2) + '\n')
  await writeFile(join(output, 'server.log'), serverLog)
  await browser?.close()
  app.kill('SIGTERM')
  fixture.closeAllConnections()
  fixture.close()
}
