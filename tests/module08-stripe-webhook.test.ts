import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'
import type Stripe from 'stripe'
import { POST } from '@/app/api/billing/webhook/route'
import { getStripe } from '@/lib/billing/stripe'

const account = 'acct_module08'
const buyer = '00000000-0000-4000-8000-000000000082'
const order = '00000000-0000-4000-8000-000000000086'
const version = '00000000-0000-4000-8000-000000000088'
const secret = 'module-08-webhook-test'
const sessionId = 'cs_test_module08'
const metadata = { application: 'ielts-writing', service: 'membership_v2', order_id: order, policy_id: version, tier: 'max' }

test('signed v2 events require canonical paid Checkout and mirror actual capture, refunds and disputes', async t => {
  const received: Record<string, unknown>[] = []
  const server = createServer(async (request, response) => {
    response.setHeader('content-type', 'application/json')
    if (request.url?.includes('/membership_orders')) {
      return response.end(JSON.stringify([{ id: order, user_id: buyer, policy_id: version, scope: 'test:' + account,
        tier: 'max', amount_minor: 5999, stripe_customer_id: 'cus_test', stripe_session_id: sessionId }]))
    }
    if (request.url?.includes('membership_apply_payment')) {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      received.push(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      return response.end('null')
    }
    if (request.url?.includes('membership_activate_invite_rewards')) return response.end('null')
    if (request.url?.includes('membership_invites')) return response.end('[]')
    response.statusCode = 404
    return response.end('{"message":"Fixture did not recognize the boundary."}')
  })

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const env = {
    STRIPE_ACCOUNT_ID: account, STRIPE_SECRET_KEY: 'sk_test_module08_fixture', STRIPE_WEBHOOK_SECRET: secret,
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:' + address.port,
    SUPABASE_SERVICE_ROLE_KEY: 'test-fixture-service', VERCEL_ENV: 'development'
  }
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]))
  Object.assign(process.env, env)
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    server.closeAllConnections()
    server.close()
  })

  const stripe = getStripe()
  const charge = {
    id: 'ch_test', customer: 'cus_test', payment_intent: 'pi_test', paid: true, captured: true, disputed: false,
    amount_captured: 5999, amount_refunded: 0, currency: 'cny', created: Math.floor(Date.now() / 1000),
    payment_method_details: { type: 'wechat_pay' },
    balance_transaction: { id: 'txn_test', net: 505, fee: 39, currency: 'gbp', exchange_rate: 0.09,
      fee_details: [{ type: 'stripe_fx_fee', amount: 8 }] }
  }
  const session = {
    id: sessionId, livemode: false, status: 'complete', payment_status: 'unpaid', mode: 'payment',
    customer: 'cus_test', client_reference_id: buyer, currency: 'cny', amount_subtotal: 5999, amount_total: 5999, metadata,
    payment_intent: { id: 'pi_test', status: 'succeeded', livemode: false, metadata, customer: 'cus_test',
      currency: 'cny', amount_received: 5999, latest_charge: charge }
  }
  const product = { id: 'prod_test', metadata }
  const price = { type: 'one_time', currency: 'cny', unit_amount: 5999, product }
  let disputeStatus = 'needs_response'
  t.mock.method(stripe.checkout.sessions, 'retrieve', async () => session as unknown as Stripe.Checkout.Session)
  t.mock.method(stripe.checkout.sessions, 'listLineItems', async () => ({ data: [{ quantity: 1, price }], has_more: false }))
  t.mock.method(stripe.checkout.sessions, 'list', async function* () { yield session })
  t.mock.method(stripe.disputes, 'list', async () => ({ data: [{ status: disputeStatus }], has_more: false }))
  t.mock.method(stripe.invoicePayments, 'list', async function* () {})

  async function webhook(type: string, object: object, options: { secret?: string; account?: string; id?: string } = {}) {
    const payload = JSON.stringify({ id: options.id || 'evt_' + type, livemode: false, account: options.account || account, type, data: { object } })
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: options.secret || secret })
    return POST(new Request('http://localhost/api/billing/webhook', {
      method: 'POST', headers: { 'stripe-signature': signature }, body: payload
    }))
  }

  assert.equal((await webhook('checkout.session.completed', session, { secret: 'wrong' })).status, 400)
  assert.equal((await webhook('checkout.session.completed', session, { account: 'acct_other' })).status, 400)
  assert.equal(received.length, 0)
  assert.equal((await webhook('checkout.session.completed', session)).status, 200)
  assert.equal((received.at(-1)?.p_fact as Record<string, unknown>).phase, 'processing')

  session.payment_status = 'paid'
  session.client_reference_id = 'wrong-buyer'
  assert.equal((await webhook('checkout.session.async_payment_succeeded', session)).status, 400)
  session.client_reference_id = buyer
  price.unit_amount = 6000
  assert.equal((await webhook('checkout.session.async_payment_succeeded', session)).status, 400)
  price.unit_amount = 5999
  assert.equal(received.length, 1)
  assert.equal((await webhook('checkout.session.async_payment_succeeded', session)).status, 200)
  const paid = received.at(-1)!
  assert.equal(paid.p_id, order)
  assert.equal(paid.p_event, 'evt_checkout.session.async_payment_succeeded:' + order)
  assert.equal((paid.p_fact as Record<string, unknown>).phase, 'paid')
  assert.equal((paid.p_fact as Record<string, unknown>).settlementCurrency, 'gbp')
  assert.equal((paid.p_fact as Record<string, unknown>).conversionFeeMinor, 8)
  assert.equal((paid.p_fact as Record<string, unknown>).amountMinor, 5999)

  charge.disputed = true
  assert.equal((await webhook('charge.dispute.created', { charge: charge.id, payment_intent: 'pi_test' })).status, 200)
  assert.equal((received.at(-1)?.p_fact as Record<string, unknown>).phase, 'disputed')
  disputeStatus = 'won'
  assert.equal((await webhook('charge.dispute.closed', { charge: charge.id, payment_intent: 'pi_test' })).status, 200)
  assert.equal((received.at(-1)?.p_fact as Record<string, unknown>).phase, 'paid')
  charge.amount_refunded = 100
  assert.equal((await webhook('charge.refunded', charge)).status, 200)
  const refunded = received.at(-1)?.p_fact as Record<string, unknown>
  assert.equal(refunded.phase, 'refunded')
  assert.equal(refunded.refundedMinor, 100)
})
