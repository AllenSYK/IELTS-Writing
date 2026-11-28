import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { readdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { chromium } from 'playwright'

const appOrigin = 'http://127.0.0.1:47331'
const dbOrigin = 'http://127.0.0.1:47330'
const secret = 'browser-fixture-credential'
const expiration = Math.floor(Date.now() / 1000) + 3600
const ids = { admin: 'ca0dd539-d980-4a6c-97d5-cbb3b8100062', user: 'c7baa019-9a0c-42cb-99b0-8d5e69716d75' }
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const identities = Object.entries(ids).map(([role, id]) => {
  const user = { id, email: role + '@fixture.invalid', role: 'authenticated', aud: 'authenticated' }
  const claims = [encode({ alg: 'HS256', typ: 'JWT' }), encode({ ...user, sub: id, exp: expiration })].join('.')
  const token = claims + '.' + createHmac('sha256', 'browser-local-fixture-only').update(claims).digest('base64url')
  return { role, user, token, cookie: 'base64-' + encode({ access_token: token, refresh_token: 'fixture', expires_at: expiration, user }) }
})
const models = []
const bindings = []
const quotaPolicies = []
const quotaWrites = []
const quotaEnabled = process.env.MODULE03_ADMIN === '1'
const writes = []
const db = createServer(async (req, res) => {
  const url = new URL(req.url, dbOrigin)
  const single = req.headers.accept?.includes('vnd.pgrst.object')
  const send = (value, status = 200) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(value))
  }
  if (url.pathname === '/auth/v1/user') {
    const identity = identities.find((item) => 'Bearer ' + item.token === req.headers.authorization)
    return identity ? send(identity.user) : send({ message: 'No user' }, 401)
  }
  if (url.pathname === '/rest/v1/rpc/get_membership_access_state') {
    let raw = ''
    for await (const part of req) raw += part
    const user = JSON.parse(raw)?.p_user_id
    const identity = identities.find((item) => item.user.id === user)
    const snapshot = identity && {
      profile_id: user, profile_email: identity.user.email, profile_display_name: 'Fixture',
      profile_role: identity.role, profile_license_status: 'active', profile_license_expires_at: new Date(expiration * 1000).toISOString()
    }
    return send(single ? snapshot ?? null : snapshot ? [snapshot] : [])
  }
  if (url.pathname === '/rest/v1/rpc/ai_quota_admin_snapshot') return send({
    policies: quotaPolicies, models: [], wallets: [],
    totals: { revenue: '0', fees: '0', refunds: '0', risk: '0', issued: '0', configured: '0', reconciled: '0',
      reserved: '0', contribution: null, outstanding: 0, missingFees: 0, missingRevenue: 0, missingPolicy: 0 },
    breakdown: [], overruns: []
  })
  if (url.pathname === '/rest/v1/rpc/ai_quota_admin_change') {
    let raw = ''
    for await (const part of req) raw += part
    const { p_change: change } = JSON.parse(raw)
    quotaWrites.push(change.action)
    if (change.action === 'preview') return send({ preview: { safe: 48, qrSafe: 50, budget: 30, qrBudget: 31.5,
      five: 0.75, daily: 1.5, weekly: 8.4, mockGrading: 2, mockPreparation: 1, publishable: true } })
    if (change.action === 'draft') {
      quotaPolicies.unshift({ id: randomUUID(), tier: change.tier, inputs: change.inputs, effective_at: null, state: 'draft' })
      return send({ versionId: quotaPolicies[0].id })
    }
    if (change.action === 'publish') {
      const item = quotaPolicies.find((entry) => entry.id === change.versionId)
      item.effective_at = new Date().toISOString()
      item.state = 'effective'
      return send({ versionId: item.id })
    }
  }
  if (url.pathname === '/rest/v1/rpc/ai_admin_snapshot') return send({ models, bindings, calls: [] })
  if (url.pathname === '/rest/v1/rpc/ai_change_model') {
    let raw = ''
    for await (const part of req) raw += part
    const input = JSON.parse(raw)
    writes.push(input)
    if (input.p_action === 'draft') {
      const versionId = randomUUID()
      const modelId = input.p_model ?? randomUUID()
      models.unshift({
        versionId, modelId, version: models.filter((item) => item.modelId === modelId).length + 1,
        ...input.p_definition, keyConfigured: true, effectiveAt: null, cancelledAt: null,
        inputPrice: input.p_input_price, outputPrice: input.p_output_price
      })
      return send(versionId)
    }
    if (input.p_action === 'publish' || input.p_action === 'rollback') {
      let version = models.find((model) => model.versionId === input.p_version)
      if (input.p_action === 'rollback') {
        version = { ...version, versionId: randomUUID(), version: models.length + 1 }
        models.unshift(version)
      }
      version.effectiveAt = input.p_effective || new Date().toISOString()
      return send(version.versionId)
    }
    if (input.p_action === 'bind') {
      const id = randomUUID()
      bindings.unshift({
        id, feature: input.p_feature, modelId: input.p_model, cancelledAt: null,
        effectiveAt: input.p_effective || new Date().toISOString()
      })
      return send(id)
    }
  }
  if (url.pathname === '/rest/v1/model_configs') {
    const version = models.find((item) => item.versionId === url.searchParams.get('id')?.slice(3))
    const stored = writes.find((item) => item.p_action === 'draft')
    if (version && stored) return send({ id: version.versionId, definition: version, encrypted_api_key: stored.p_encrypted_key })
  }
  return send(single ? null : [])
})

assert.ok(!(await readdir('.')).some((file) => file === '.env' || (file.startsWith('.env.') && file !== '.env.example')))
db.listen(47330, '127.0.0.1')
await once(db, 'listening')
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '47331'], {
  env: {
    PATH: process.env.PATH, NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_SUPABASE_URL: dbOrigin,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'local-fixture-anon', SUPABASE_SERVICE_ROLE_KEY: 'local-fixture-service',
    AI_SETTINGS_ENCRYPTION_KEY: 'browser-fixture-master'
  },
  stdio: ['ignore', 'pipe', 'pipe']
})
let serverLog = ''
for (const stream of [app.stdout, app.stderr]) stream.on('data', (part) => { serverLog += part })
const browser = await chromium.launch()
const report = []
try {
  for (let i = 0; i < 100; i++) {
    if (await fetch(appOrigin + '/robots.txt').then((result) => result.ok).catch(() => false)) break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  const modelApi = appOrigin + '/api/admin/models/gateway'
  assert.equal((await fetch(modelApi)).status, 401)
  if (quotaEnabled) assert.equal((await fetch(appOrigin + '/api/admin/ai-quota')).status, 401)
  for (const identity of identities) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await context.addCookies([{ name: 'sb-127-auth-token', value: identity.cookie, url: appOrigin }])
    if (identity.role === 'user') {
      assert.equal((await context.request.get(modelApi)).status(), 403)
      if (quotaEnabled) assert.equal((await context.request.get(appOrigin + '/api/admin/ai-quota')).status(), 403)
      await context.close()
      continue
    }
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(appOrigin + '/admin/models')
    await page.getByRole('heading', { name: '模型与版本' }).waitFor()
    await page.getByLabel('显示名称').fill('Browser fixture')
    await page.getByLabel('供应商').fill('openai')
    await page.getByLabel('API 端点 (HTTPS)').fill('https://api.openai.com/v1/chat/completions')
    await page.getByLabel('实际 Model ID').fill('model-fixture')
    await page.getByLabel('输入价 (人民币 / 百万 Token)').fill('0.1234567891')
    await page.getByLabel('输出价 (人民币 / 百万 Token)').fill('2.5')
    await page.locator('input[name="apiKey"]').fill(secret)
    await page.getByRole('button', { name: '保存新草稿' }).press('Enter')
    await page.getByText('草稿已保存。', { exact: true }).waitFor()
    await page.getByText('版本 1 · 草稿 · model-fixture').press('Enter')
    await page.getByRole('button', { name: '发布版本' }).click()
    await page.getByText('模型版本已发布。', { exact: true }).waitFor()
    await page.getByLabel('业务', { exact: true }).selectOption('task1_prompt')
    await page.getByRole('button', { name: '保存业务绑定' }).click()
    await page.getByText('业务绑定已保存。', { exact: true }).waitFor()
    await page.getByText('版本 1 · 已发布 · model-fixture').click()
    const rollback = page.getByRole('button', { name: '回滚到此版本' })
    if (!(await rollback.isVisible())) await page.getByText('版本 1 · 已发布 · model-fixture').click()
    await rollback.click()
    await page.getByText('已创建回滚版本。', { exact: true }).waitFor()
    assert.deepEqual(writes.map((entry) => entry.p_action), ['draft', 'publish', 'bind', 'rollback'])
    assert.ok(!JSON.stringify(writes).includes(secret))
    assert.ok(!(await (await context.request.get(modelApi)).text()).includes('v1.dedicated.'))
    assert.equal(await page.locator('input[name="apiKey"]').inputValue(), '')
    await page.setViewportSize({ width: 390, height: 844 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    if (quotaEnabled) {
      await page.getByRole('link', { name: '成本与会员额度' }).click()
      const form = page.getByRole('form', { name: '额度版本' })
      for (const [field, value] of [['price', '80'], ['infrastructure', '2'], ['risk', '2'], ['margin', '0.25'],
        ['tax', '3'], ['days', '30'], ['budget', '30'], ['stripeFeeAmount', '2'], ['qrFeeAmount', '1']]) {
        await form.locator(`[name="${field}"]`).fill(value)
      }
      await form.getByRole('button', { name: '预览' }).press('Enter')
      await page.getByText('通过发布校验').waitFor()
      await page.getByText('扫码安全上限 ¥50', { exact: false }).waitFor()
      await form.getByRole('button', { name: '保存草稿' }).click()
      await page.getByText('草稿已保存。', { exact: true }).waitFor()
      await page.getByRole('button', { name: '发布', exact: true }).click()
      await page.getByText('版本已发布。', { exact: true }).waitFor()
      await page.getByText('PRO · ¥30 · 已生效', { exact: false }).waitFor()
      assert.deepEqual(quotaWrites, ['preview', 'draft', 'publish'])
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      report.push('admin quota forms posted preview, draft and publish; ordinary member and anonymous denied; 390px without body overflow')
    }
    assert.deepEqual(errors, [])
    report.push('authenticated admin saved a draft by keyboard, published, bound, rolled back; 390px without body overflow')
    await context.close()
  }
  report.push('anonymous and ordinary member denied; stored key never returned')
  await writeFile(process.argv[2] || 'module02-admin-browser.json', JSON.stringify({ browser: browser.version(), report }, null, 2) + '\n')
} finally {
  await browser.close()
  if (app.exitCode === null) {
    app.kill()
    await once(app, 'exit')
  }
  db.closeAllConnections()
  await new Promise((resolve) => db.close(resolve))
  if (process.exitCode) console.error(serverLog)
}
