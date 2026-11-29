import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { parseEnv } from 'node:util'
import { chromium } from 'playwright'
import { setTimeout } from 'node:timers/promises'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getStripe } from '@/lib/billing/stripe'
import { startMembershipStripeCheckout, syncMembershipStripeCharge, syncMembershipStripeEvent } from '@/lib/billing/membership-stripe'
import { essayReviewCheckoutEnabled, startEssayReviewCheckout } from '@/lib/billing/essay-review'
import type { StoredMembershipOrder } from '@/lib/billing/membership-orders'

const config = process.argv[2]
assert.ok(config, 'Pass a Stripe sandbox-only environment file.')
const env = parseEnv(await readFile(config, 'utf8'))
assert.match(env.STRIPE_SECRET_KEY || '', /^(sk|rk)_test_/)
assert.match(env.STRIPE_ACCOUNT_ID || '', /^acct_/)
Object.assign(process.env, {
  STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_ACCOUNT_ID: env.STRIPE_ACCOUNT_ID,
  STRIPE_WEBHOOK_SECRET: 'local-signature-fixture', MEMBERSHIP_TEST_PAYMENTS: 'true',
  STRIPE_ESSAY_REVIEW_TEST_ENABLED: 'false', VERCEL_ENV: 'development'
})

const stripe = getStripe()
const account = await stripe.accounts.retrieve(null)
assert.equal(account.id, env.STRIPE_ACCOUNT_ID)
const methods = await stripe.paymentMethodConfigurations.list({ limit: 20 })
const configResult = methods.data.filter(row => row.is_default && row.active && !row.livemode).map(row => ({
  alipay: { available: row.alipay?.available, enabled: row.alipay?.display_preference.value },
  wechatPay: { available: row.wechat_pay?.available, enabled: row.wechat_pay?.display_preference.value }
}))
assert.ok(configResult.length)
console.log('Stripe test payment method configurations', JSON.stringify(configResult))

const refs: string[] = []
const userId = randomUUID()
const customer = await stripe.customers.create({ email: 'membership-audit@example.invalid', metadata: { purpose: 'module-08-sandbox' } })
const now = Date.now()
const order: StoredMembershipOrder = {
  id: randomUUID(), user_id: userId, scope: 'test:' + account.id,
  policy_id: randomUUID(), tier: 'max', amount_minor: 5999, currency: 'cny',
  method: 'stripe', payment_state: 'pending', paid_minor: null, refunded_minor: 0,
  created_at: new Date(now).toISOString(), expires_at: new Date(now + 45 * 60_000).toISOString(),
  starts_at: null, ends_at: null, qr_bonus_applied: false, qr_account_id: null, memo: '',
  stripe_customer_id: customer.id, stripe_session_id: null
}
const commits: Record<string, unknown>[] = []
const service = {
  from(table: string) {
    if (table === 'membership_invites') {
      const inviter = { select: () => inviter, eq: () => inviter, maybeSingle: () => ({ data: null, error: null }) }
      return inviter
    }
    assert.equal(table, 'membership_orders')
    const query = {
      update(value: { stripe_session_id: string }) { order.stripe_session_id = value.stripe_session_id; return query },
      select() { return query },
      eq() { return query },
      is() { return query },
      maybeSingle() { return Promise.resolve({ data: order, error: null }) }
    }
    return query
  },
  rpc(name: string, args: { p_fact: Record<string, unknown> }) {
    if (name === 'membership_apply_payment') commits.push(args.p_fact)
    else assert.equal(name, 'membership_activate_invite_rewards')
    return { error: null }
  }
} as unknown as SupabaseClient

try {
  const url = await startMembershipStripeCheckout(service, order, 'http://127.0.0.1:47331')
  const sessionId = order.stripe_session_id as string | null
  assert.ok(sessionId && sessionId.startsWith('cs_test_'))
  refs.push(sessionId)
  assert.equal(await startMembershipStripeCheckout(service, order, 'http://127.0.0.1:47331'), url)
  const session = await stripe.checkout.sessions.retrieve(sessionId)
  assert.equal(session.mode, 'payment')
  assert.equal(session.amount_total, order.amount_minor)
  assert.equal(session.currency, 'cny')
  assert.equal(session.payment_status, 'unpaid')
  assert.equal(session.livemode, false)
  assert.equal(session.metadata?.policy_id, order.policy_id)
  const lines = await stripe.checkout.sessions.listLineItems(sessionId, { limit: 2, expand: ['data.price.product'] })
  assert.equal(lines.data.length, 1)
  assert.equal(lines.data[0].price?.type, 'one_time')
  assert.equal(await syncMembershipStripeEvent(service, sessionId, { id: 'open-validation', type: 'checkout.session.completed' }), true)
  assert.equal(commits.length, 0)
  console.log('PASS real Stripe test-mode CNY one-time Checkout, price/version, reuse, unpaid guard')

  if (process.argv.includes('--api-card')) {
    // Direct sandbox PaymentIntents exercise Stripe itself without a hosted test card form.
    // These are deliberately not Checkout orders and must not confer membership access.
    const amount = 5999
    const sandboxPayment = (payment_method: string) => stripe.paymentIntents.create({
      amount, currency: 'cny', payment_method, confirm: true,
      automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
      metadata: { purpose: 'module-10-card-api' },
    })
    const paid = await sandboxPayment('pm_card_visa')
    assert.equal(paid.livemode, false)
    assert.equal(paid.status, 'succeeded')
    assert.equal(paid.amount_received, amount)
    assert.equal(paid.currency, 'cny')
    assert.equal(typeof paid.latest_charge, 'string')
    const partial = await stripe.refunds.create({ payment_intent: paid.id, amount: 100 })
    assert.equal(partial.status, 'succeeded')
    assert.equal(partial.amount, 100)
    const chargeId = paid.latest_charge as string
    assert.equal((await stripe.charges.retrieve(chargeId)).amount_refunded, 100)
    const remainder = await stripe.refunds.create({ payment_intent: paid.id })
    assert.equal(remainder.status, 'succeeded')
    assert.equal(remainder.amount, amount - 100)
    assert.equal((await stripe.charges.retrieve(chargeId)).refunded, true)
    console.log('PASS real Stripe sandbox CNY PaymentIntent, partial refund and full refund')

    const contested = await sandboxPayment('pm_card_createDispute')
    assert.equal(contested.livemode, false)
    assert.equal(contested.status, 'succeeded')
    let dispute
    for (let attempt = 0; attempt < 8; attempt++) {
      const disputes = await stripe.disputes.list({ payment_intent: contested.id, limit: 1 })
      dispute = disputes.data[0]
      if (dispute) break
      await setTimeout(750)
    }
    assert.ok(dispute)
    assert.equal(dispute.livemode, false)
    assert.equal(dispute.amount, amount)
    assert.equal(dispute.reason, 'fraudulent')
    assert.equal(commits.length, 0)
    console.log('PASS real Stripe sandbox CNY dispute without issuing a membership')
  }

  if (process.argv.includes('--pay-card')) {
    const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
    try {
      const page = await browser.newPage({ locale: 'en-US' })
      await page.goto(url, { waitUntil: 'domcontentloaded' })
      const diagnostics: string[] = []
      page.on('requestfailed', request => diagnostics.push(new URL(request.url()).hostname + ' ' + request.failure()?.errorText))
      let cardFrame = page.mainFrame()
      try {
        for (let attempt = 0; attempt < 20; attempt++) {
          const frameFound = await Promise.all(page.frames().map(async frame => {
            const option = frame.getByText(/^(Card|银行卡|信用卡|借记卡)$/).first()
            const field = frame.locator('input[name="cardNumber"]')
            if (!await field.isVisible() && await option.isVisible()) await option.click()
            return await field.isVisible() ? frame : null
          })).then(frames => frames.find(Boolean))
          if (frameFound) { cardFrame = frameFound; break }
          await setTimeout(750)
        }
        await cardFrame.locator('input[name="cardNumber"]').waitFor({ timeout: 1000 })
      } catch (error) {
        console.log('Hosted browser checkout form unavailable', JSON.stringify({
          status: session.status, methods: session.payment_method_types, network: [...new Set(diagnostics)].slice(0, 8),
          title: await page.title(),
          visibleFields: await page.locator('input').evaluateAll(inputs => inputs.map(input => input.getAttribute('name'))),
          heading: (await page.locator('body').innerText()).slice(0, 250)
        }))
        throw error
      }
      await cardFrame.locator('input[name="cardNumber"]').fill('4242424242424242')
      await cardFrame.locator('input[name="cardExpiry"]').fill('1234')
      await cardFrame.locator('input[name="cardCvc"]').fill('123')
      for (const [name, value] of [['email','membership-audit@example.invalid'], ['billingName','Sandbox Test'], ['billingPostalCode','12345']]) {
        const field = cardFrame.locator('input[name="' + name + '"]')
        if (await field.isVisible() && await field.isEditable()) await field.fill(value)
      }
      await cardFrame.locator('button[type="submit"]').first().click()
      let paid = await stripe.checkout.sessions.retrieve(sessionId)
      for (let attempt = 0; paid.payment_status !== 'paid' && attempt < 25; attempt++) {
        await setTimeout(1000)
        paid = await stripe.checkout.sessions.retrieve(sessionId)
      }
      assert.equal(paid.payment_status, 'paid')
      assert.equal(typeof paid.payment_intent, 'string')
      await syncMembershipStripeEvent(service, sessionId, { id: 'sandbox-paid', type: 'checkout.session.completed' })
      assert.equal(commits.at(-1)?.phase, 'paid')
      assert.equal(commits.at(-1)?.amountMinor, order.amount_minor)
      assert.equal(commits.at(-1)?.currency, 'cny')
      await stripe.refunds.create({ payment_intent: paid.payment_intent as string, amount: 100 })
      await syncMembershipStripeCharge(service, paid.payment_intent as string, { id: 'sandbox-refund', type: 'charge.refunded' })
      assert.equal(commits.at(-1)?.phase, 'refunded')
      assert.equal(commits.at(-1)?.refundedMinor, 100)
      console.log('PASS Stripe sandbox hosted card payment, canonical fulfillment and partial test refund')
    } finally {
      await browser.close()
    }
  }

  assert.equal(essayReviewCheckoutEnabled(), false)
  await assert.rejects(startEssayReviewCheckout('http://127.0.0.1:47331', randomUUID()))
  process.env.STRIPE_ESSAY_REVIEW_TEST_ENABLED = 'true'
  const attempt = randomUUID()
  const essayUrl = new URL(await startEssayReviewCheckout('http://127.0.0.1:47331', attempt))
  const essayId = essayUrl.pathname.split('/').at(-1)!
  assert.match(essayId, /^cs_test_/)
  refs.push(essayId)
  const essay = await stripe.checkout.sessions.retrieve(essayId)
  assert.equal(essay.livemode, false)
  assert.equal(essay.mode, 'payment')
  assert.equal(essay.amount_total, 500)
  assert.equal(essay.currency, 'gbp')
  assert.equal(essay.metadata?.service, 'essay_review')
  assert.equal(essay.metadata?.order_id, undefined)
  console.log('PASS separate test-only GBP 5 Checkout and independent flag')
} finally {
  for (const id of refs) {
    const session = await stripe.checkout.sessions.retrieve(id)
    if (session.status === 'open') await stripe.checkout.sessions.expire(id)
  }
  await stripe.customers.del(customer.id)
}
