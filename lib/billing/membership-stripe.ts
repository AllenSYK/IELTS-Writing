import type { SupabaseClient } from '@supabase/supabase-js'
import type Stripe from 'stripe'
import { billingScope, membershipOrderScope, membershipStripeCheckoutEnabled } from './config'
import { membershipNames } from './membership-offers'
import { settleMembershipInvites, type StoredMembershipOrder } from './membership-orders'
import { checkoutPresentation } from './presentation'
import { BillingError, getStripe, objectId } from './stripe'

const productKey = 'membership_v2'
type BillingEventRef = { id: string; type: string }

function checkoutUrl(session: Stripe.Checkout.Session) {
  const url = session.url && new URL(session.url)
  if (session.status !== 'open' || !url || url.origin !== 'https://checkout.stripe.com') {
    throw new BillingError('付款链接已结束，请在会员中心查看订单。', 409)
  }
  return url.href
}

export async function startMembershipStripeCheckout(service: SupabaseClient, order: StoredMembershipOrder, origin: string) {
  if (!membershipStripeCheckoutEnabled() || !order.stripe_customer_id) throw new BillingError('Stripe 测试付款尚未开放。')
  const stripe = getStripe()
  if (order.stripe_session_id) return checkoutUrl(await stripe.checkout.sessions.retrieve(order.stripe_session_id))
  const expires = Math.floor(Date.parse(order.expires_at) / 1000)
  if (expires < Math.floor(Date.now() / 1000) + 30 * 60) throw new BillingError('订单已无法创建收银台，请重新下单。', 409)
  const meta = { application: 'ielts-writing', service: productKey, order_id: order.id, policy_id: order.policy_id, tier: order.tier }
  const session = await stripe.checkout.sessions.create({
    ...(origin.startsWith('https:') ? checkoutPresentation(origin) : { locale: 'zh' }),
    mode: 'payment',
    customer: order.stripe_customer_id,
    client_reference_id: order.user_id,
    expires_at: expires,
    line_items: [{ quantity: 1, price_data: {
      currency: 'cny', unit_amount: order.amount_minor,
      product_data: { name: `${membershipNames[order.tier]} 写作会员 · 30 天`, metadata: meta }
    } }],
    adaptive_pricing: { enabled: false },
    payment_method_options: { wechat_pay: { client: 'web' } },
    metadata: meta,
    payment_intent_data: { metadata: meta },
    success_url: `${origin}/billing?checkout=success&order=${order.id}`,
    cancel_url: `${origin}/billing?checkout=canceled&order=${order.id}`
  }, { idempotencyKey: `ielts-membership:${order.id}` })
  const { data, error } = await service.from('membership_orders').update({ stripe_session_id: session.id })
    .eq('scope', order.scope).eq('user_id', order.user_id).eq('id', order.id)
    .is('stripe_session_id', null).select('stripe_session_id').maybeSingle()
  if (error) throw error
  if (!data) {
    const { data: saved, error: savedError } = await service.from('membership_orders').select('stripe_session_id')
      .eq('id', order.id).eq('user_id', order.user_id).eq('scope', order.scope).single()
    if (savedError) throw savedError
    if (saved.stripe_session_id !== session.id) throw new BillingError('收银台订单绑定失败。')
  }
  return checkoutUrl(session)
}

function samePurchase(meta: Stripe.Metadata | null | undefined, order: StoredMembershipOrder) {
  return meta?.application === 'ielts-writing' && meta.service === productKey && meta.order_id === order.id
    && meta.policy_id === order.policy_id && meta.tier === order.tier
}

export async function syncMembershipStripeEvent(service: SupabaseClient, id: string, event: BillingEventRef) {
  const scope = billingScope()
  if (!scope || scope.livemode) return false
  const { data: order, error } = await service.from('membership_orders').select('*')
    .eq('stripe_session_id', id).eq('scope', membershipOrderScope()!).eq('method', 'stripe').maybeSingle<StoredMembershipOrder>()
  if (error?.code === 'PGRST205' || error?.code === '42P01') return false
  if (error) throw error
  if (!order) return false
  if (!order.user_id) return true

  const stripe = getStripe()
  const observedAt = new Date().toISOString()
  const session = await stripe.checkout.sessions.retrieve(id, { expand: ['payment_intent.latest_charge.balance_transaction'] })
  if (session.id !== id || !samePurchase(session.metadata, order) || session.livemode !== scope.livemode
    || session.mode !== 'payment' || objectId(session.customer) !== order.stripe_customer_id
    || session.client_reference_id !== order.user_id || session.currency !== 'cny'
    || session.amount_subtotal !== order.amount_minor || session.amount_total !== order.amount_minor
    || session.total_details?.amount_tax || session.total_details?.amount_discount || session.total_details?.amount_shipping) {
    throw new BillingError('付款资料与订单不符。', 400)
  }

  const commit = async (fact: Record<string, unknown>) => {
    const { error } = await service.rpc('membership_apply_payment', {
      p_id: order.id, p_event: `${event.id}:${order.id}`, p_kind: event.type, p_fact: { observedAt, ...fact }
    })
    if (error) throw error
  }

  if (session.status !== 'complete' || session.payment_status !== 'paid') {
    if (event.type === 'checkout.session.async_payment_failed') await commit({ phase: 'failed' })
    else if (session.status === 'complete') await commit({ phase: 'processing' })
    return true
  }

  const items = await stripe.checkout.sessions.listLineItems(id, { limit: 2, expand: ['data.price.product'] })
  const line = items.data[0]
  const price = line?.price
  const product = price?.product
  const intent = typeof session.payment_intent === 'object' && session.payment_intent
  const charge = intent && typeof intent.latest_charge === 'object' && intent.latest_charge
  if (items.has_more || items.data.length !== 1 || line.quantity !== 1 || price?.type !== 'one_time'
    || price.currency !== 'cny' || price.unit_amount !== order.amount_minor
    || typeof product !== 'object' || product.deleted || !samePurchase(product.metadata, order)
    || !intent || !charge || intent.status !== 'succeeded' || intent.livemode !== scope.livemode
    || !samePurchase(intent.metadata, order) || objectId(intent.customer) !== order.stripe_customer_id
    || intent.currency !== 'cny' || intent.amount_received !== order.amount_minor
    || !charge.paid || !charge.captured || charge.currency !== 'cny' || charge.amount_captured !== order.amount_minor
    || objectId(charge.payment_intent) !== intent.id || objectId(charge.customer) !== order.stripe_customer_id) {
    throw new BillingError('已付款金额、商品或归属校验失败。', 400)
  }

  let phase = 'paid'
  if (charge.amount_refunded > 0) phase = 'refunded'
  else if (charge.disputed || event.type.startsWith('charge.dispute.')) {
    const disputes = await stripe.disputes.list({ charge: charge.id, limit: 100 })
    if (disputes.data.some(dispute => dispute.status === 'lost')) phase = 'charged_back'
    else if (!disputes.data.length || disputes.has_more || disputes.data.some(dispute => !['won', 'warning_closed', 'prevented'].includes(dispute.status))) phase = 'disputed'
  }

  const balance = typeof charge.balance_transaction === 'object' ? charge.balance_transaction : null
  const fxFees = balance?.fee_details.filter(detail => detail.type === 'stripe_fx_fee')
  await commit({
    phase, transactionId: intent.id, paidAt: new Date(charge.created * 1000).toISOString(),
    amountMinor: order.amount_minor, currency: 'cny', refundedMinor: charge.amount_refunded,
    paymentMethod: charge.payment_method_details?.type,
    netMinor: balance?.net, feeMinor: balance?.fee, settlementCurrency: balance?.currency,
    settlementReference: balance?.id, exchangeRate: balance?.exchange_rate,
    conversionFeeMinor: fxFees?.length ? fxFees.reduce((total, row) => total + row.amount, 0) : undefined
  })
  if (phase === 'paid') await settleMembershipInvites(service, order.user_id, order.scope)
  return true
}

export async function syncMembershipStripeCharge(service: SupabaseClient, intentId: string, event: BillingEventRef) {
  const scope = membershipOrderScope()
  if (!scope?.startsWith('test:')) return
  // Only locally reserved membership sessions can reach fulfillment.
  const sessions = getStripe().checkout.sessions.list({ payment_intent: intentId, limit: 10 })
  for await (const session of sessions) {
    if (session.metadata?.service === productKey) await syncMembershipStripeEvent(service, session.id, event)
  }
}

export function isMembershipCheckoutSession(session: Stripe.Checkout.Session) {
  return session.metadata?.application === 'ielts-writing' && session.metadata.service === productKey
}
