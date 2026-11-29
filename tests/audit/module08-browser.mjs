import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const orderId = '00000000-0000-4000-8000-000000000080'
const code = 'B172EC032123'
const qrPng = (await readFile(new URL('../../public/brand/kongyumeng-logo.png', import.meta.url))).toString('base64')
const account = { id: 'fixture-merchant', channel: 'alipay', payee: '隔离测试商户', account_reference: 'merchant-sandbox-A', image_mime: 'image/png', image_base64: qrPng }
const proofNumber = 'alipay_fixture0123'
const memo = 'IELTS-FAKESTATEMENT-FIXTURE'

export function membershipFixture(actor, admin) {
  let order = null
  let proof = null
  let confirmed = false
  let invitations = 0
  const now = new Date()
  const day = 86_400_000
  const expiry = new Date(+now + 45 * 60_000).toISOString()
  const start = now.toISOString()
  const end = new Date(+now + 30 * day).toISOString()
  const offers = ['pro', 'max', 'ultra'].map((tier, i) => ({
    tier, policy_id: '00000000-0000-4000-8000-0000000000' + (90 + i), amount_minor: (i + 1) * 3000, qr_bonus_percent: 5
  }))

  async function handle(resource, request, url, send, row) {
    const data = async () => {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      return JSON.parse(Buffer.concat(chunks))
    }
    if (['rpc/get_membership_access_state', 'rpc/get_web_license_access_state'].includes(resource)) {
      const { p_user_id } = await data()
      const user = p_user_id === admin.id ? admin : actor
      row({ profile_id: user.id, profile_role: user === admin ? 'admin' : 'user', profile_email: user.email, profile_license_status: 'inactive', profile_license_expires_at: null })
    } else if (resource === 'rpc/membership_catalog') send(offers)
    else if (resource === 'stripe_billing_customers' || resource === 'stripe_billing_subscriptions' || resource === 'stripe_billing_payments') row(null)
    else if (resource === 'membership_qr_accounts') {
      if (url.searchParams.has('id')) row(account)
      else send([account])
    } else if (resource === 'rpc/membership_begin_order') {
      const input = await data()
      assert.equal(input.p_user, actor.id)
      assert.equal(input.p_method, 'qr')
      assert.equal(input.p_channel, 'alipay')
      assert.equal(input.p_tier, 'max')
      assert.equal(input.p_expected_policy, offers[1].policy_id)
      assert.equal(Object.hasOwn(input, 'amountMinor'), false)
      assert.match(input.p_scope, /^test:/)
      order = { id: orderId, user_id: actor.id, scope: input.p_scope, ...offers[1],
        currency: 'cny', method: 'qr', qr_account_id: account.id, payment_state: 'pending',
        memo, created_at: start, expires_at: expiry, starts_at: null, ends_at: null, refunded_minor: 0, paid_minor: null
      }
      row(order)
    } else if (resource === 'rpc/membership_save_proof') {
      const input = await data()
      assert.equal(input.p_user, actor.id)
      assert.equal(input.p_id, orderId)
      assert.equal(input.p_tx, proofNumber)
      assert.equal(input.p_allow_ocr, true)
      assert.equal(input.p_mime, 'image/png')
      assert.match(input.p_digest, /^[a-f0-9]{64}$/)
      proof = { transaction_id: proofNumber, submitted_at: start, delete_after: end, deleted_at: null, allow_ocr: true }
      order.payment_state = 'processing'
      send(null)
    } else if (resource === 'membership_orders') {
      const queryState = url.searchParams.get('payment_state')
      const wantProof = url.searchParams.get('select')?.includes('membership_payment_proofs')
      const queryUser = url.searchParams.get('user_id')
      const queryId = url.searchParams.get('id')
      if ((queryState && queryState !== 'eq.' + order?.payment_state) || (queryUser && queryUser !== 'eq.' + actor.id) || (queryId && queryId !== 'eq.' + orderId)) row(null)
      else row(order && (wantProof ? { ...order, membership_payment_proofs: proof, membership_qr_accounts: account } : order))
    } else if (resource === 'membership_payment_proofs') {
      assert.equal(url.searchParams.get('order_id'), 'eq.' + orderId)
      row(proof && { mime: 'image/png', bytes: '\\x' + Buffer.from(qrPng, 'base64').toString('hex'), allow_ocr: true })
    } else if (resource === 'rpc/membership_verify_qr') {
      const { p_actor, p_id, p_action, p_fact } = await data()
      assert.equal(p_actor, admin.id)
      assert.equal(p_id, orderId)
      assert.equal(p_action, 'confirm')
      assert.equal(p_fact.confirmed, true)
      assert.equal(p_fact.statementReference, 'fixture-statement')
      assert.equal(p_fact.transactionId, proofNumber)
      assert.equal(p_fact.amountMinor, 6000)
      assert.equal(p_fact.feeMinor, 60)
      assert.equal(p_fact.memo, memo)
      assert.equal(p_fact.account, 'merchant-sandbox-A')
      assert.equal(p_fact.channel, 'alipay')
      assert.equal(p_fact.currency, 'cny')
      assert.ok(p_fact.paidAt.endsWith('+08:00'))
      Object.assign(order, { payment_state: 'paid', paid_minor: 6000, paid_at: start, starts_at: start, ends_at: end, qr_bonus_applied: true })
      confirmed = true
      send(null)
    } else if (['rpc/membership_purge_proofs','rpc/membership_activate_invite_rewards'].includes(resource)) send(null)
    else if (resource === 'membership_invites' || resource === 'membership_payment_settings' || resource === 'ai_quota_marketing_wallets') row(null)
    else if (resource === 'rpc/membership_invitation_summary') {
      assert.equal((await data()).p_user, actor.id)
      invitations++
      send({ code, records: [{ createdAt: start, direction: 'sent', status: 'active', startsAt: start, endsAt: end, usedPercent: 0 }] })
    } else if (resource === 'rpc/ai_quota_snapshot') {
      send(confirmed ? { state: 'metered', periodEndsAt: end, windows: Object.fromEntries(['five','daily','weekly','period'].map(key => [key, { usedPercent: 4, recoversAt: null }])) } : { state: 'legacy' })
    } else if (resource === 'rpc/list_recent_writing_record_summaries') {
      send([{ id: 'd004f33c-a7bb-4863-95b9-321b31421dc8', title: '历史夹具作文', task_type: 'task1', submitted_at: start, processing_status: 'complete', evaluation: { overallBand: 6 } }])
    } else return false
    return true
  }
  return { handle, stats: () => ({ proofUploaded: Boolean(proof), merchantConfirmed: confirmed, invitations }) }
}

export async function verifyModule08({ browser, appOrigin, cookie, adminCookie, fixture, output }) {
  const session = async (value, viewport = { width: 390, height: 844 }) => {
    const ctx = await browser.newContext({ viewport, locale: 'zh-CN', permissions: ['clipboard-read', 'clipboard-write'] })
    if (value) await ctx.addCookies([{ name: 'sb-127-auth-token', value, url: appOrigin }])
    return ctx
  }
  const client = await session(cookie)
  const admin = await session(adminCookie, { width: 1280, height: 900 })
  const guest = await session(null)
  const page = await client.newPage()
  const operations = await admin.newPage()
  const register = await guest.newPage()
  const consoleErrors = []
  for (const tab of [page, operations, register]) tab.on('pageerror', error => consoleErrors.push(error.message))
  try {
    await page.goto(appOrigin + '/billing?checkout=success&order=' + orderId)
    await page.getByText('当前无有效会员', { exact: true }).waitFor()
    assert.equal(await page.getByText('该订单已确认到账。', { exact: true }).count(), 0)
    assert.equal((await client.request.post(appOrigin + '/api/billing/trial')).status(), 410)
    assert.equal((await client.request.post(appOrigin + '/api/ai/generate-prompt', { data: {} })).status(), 403)
    const history = await page.goto(appOrigin + '/history')
    assert.equal(history.status(), 200)
    assert.equal(new URL(page.url()).pathname, '/history')
    await page.goto(appOrigin + '/pricing')
    await page.getByRole('radio', { name: /Max/ }).check()
    await page.getByRole('radio', { name: /支付宝扫码/ }).check()
    await page.getByRole('checkbox', { name: /我同意/ }).check()
    await page.getByRole('button', { name: '创建扫码订单' }).click()
    await page.getByRole('heading', { name: '支付宝扫码测试' }).waitFor()
    await page.getByLabel('交易编号（必填）').fill(proofNumber)
    await page.getByLabel(/付款截图/).setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from(qrPng, 'base64') })
    await page.getByRole('checkbox', { name: /同意用 AI/ }).check()
    await page.getByRole('button', { name: '提交凭证' }).click()
    await page.getByText(/已提交凭证/).waitFor()
    assert.equal(fixture.stats().proofUploaded, true)
    assert.equal(fixture.stats().merchantConfirmed, false)
    assert.equal((await client.request.get(appOrigin + '/api/admin/membership-payments?proof=' + orderId)).status(), 403)
    await page.goto(appOrigin + '/billing')
    await page.getByText('待核验', { exact: false }).first().waitFor()
    await page.getByText('当前无有效会员', { exact: true }).waitFor()

    await operations.goto(appOrigin + '/admin/memberships/payments')
    await operations.getByRole('button', { name: '核验到账或退款' }).click()
    assert.equal((await admin.request.get(appOrigin + '/api/admin/membership-payments?proof=' + orderId)).status(), 200)
    await operations.getByLabel('商户流水编号').fill('fixture-statement')
    await operations.getByLabel('流水渠道').selectOption('alipay')
    await operations.getByLabel('流水币种').selectOption('cny')
    await operations.getByLabel('流水收款账户').fill('merchant-sandbox-A')
    await operations.getByLabel('流水交易编号').fill(proofNumber)
    await operations.getByLabel('流水付款备注').fill(memo)
    await operations.getByLabel('流水到账时间（北京时间）').fill('2026-11-29T10:30:12')
    await operations.getByLabel('实际到账前支付金额（元）').fill('60')
    await operations.getByLabel('流水手续费（元）').fill('0.60')
    await operations.getByRole('checkbox', { name: /已登录收款商户/ }).check()
    const posted = operations.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/api/admin/membership-payments'))
    await operations.getByRole('button', { name: '确认到账' }).click()
    assert.equal((await posted).status(), 200)
    assert.equal(fixture.stats().merchantConfirmed, true)
    await page.getByRole('button', { name: '刷新订单' }).click()
    await page.getByText('Max', { exact: true }).waitFor()
    await page.getByText('会员周期 · 已用 4%').waitFor()
    await page.screenshot({ path: join(output, 'membership-390.png'), fullPage: true })

    await page.getByRole('link', { name: '邀请码与奖励' }).click()
    await page.getByLabel('邀请码', { exact: true }).waitFor()
    assert.equal(await page.getByLabel('邀请码', { exact: true }).inputValue(), code)
    await page.getByRole('button', { name: '复制邀请码' }).click()
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), code)
    const url = await page.getByLabel('邀请链接').inputValue()
    await register.goto(url)
    assert.equal(await register.getByLabel('邀请码（选填）').inputValue(), code)
    await page.getByText('额度可用', { exact: true }).waitFor()
    await page.screenshot({ path: join(output, 'invitations-390.png'), fullPage: true })
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 850 })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'Invitation page overflow')
    }
    assert.deepEqual(consoleErrors, [])
    return { ...fixture.stats(), clipboard: true, registerPrefill: true, unpaidRetainsHistory: true, widths: [320, 390, 1440], consoleErrors }
  } finally {
    await Promise.all([client.close(), admin.close(), guest.close()])
  }
}
