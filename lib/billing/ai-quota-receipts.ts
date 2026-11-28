import type { SupabaseClient } from '@supabase/supabase-js'
import type Stripe from 'stripe'

type StripeQuotaSource = 'stripe' | 'stripe_payment'
export type StripeQuotaFact = {
  userId: string
  sourceId: string
  orderedAt: string
  startsAt?: string
  endsAt?: string
  tier: 'pro'
  channel: 'qr' | 'stripe'
  revenueCny?: string
  paymentFeeCny?: string
  refundedCny?: string
  evidence: string
}

export function stripeCnyMinor(minor: number, currency: string) {
  return currency === 'cny' && Number.isSafeInteger(minor) && minor >= 0 ? (minor / 100).toFixed(2) : undefined
}

export function stripeChargeFacts(intent: string | Stripe.PaymentIntent | null) {
  const charge = typeof intent === 'object' && intent !== null && typeof intent.latest_charge === 'object'
    ? intent.latest_charge : null
  if (!charge?.paid || !charge.payment_method_details) return null
  const method = charge.payment_method_details.type
  const balance = typeof charge.balance_transaction === 'object' ? charge.balance_transaction : null
  return {
    channel: (method === 'alipay' || method === 'wechat_pay' ? 'qr' : 'stripe') as StripeQuotaFact['channel'],
    revenueCny: stripeCnyMinor(charge.amount_captured, charge.currency) ?? (balance ? stripeCnyMinor(balance.amount, balance.currency) : undefined),
    paymentFeeCny: balance ? stripeCnyMinor(balance.fee, balance.currency) : undefined,
    refundedCny: stripeCnyMinor(charge.amount_refunded, charge.currency)
  }
}

export async function syncStripeQuotaReceipt(
  service: SupabaseClient, source: StripeQuotaSource, snapshot: Record<string, unknown>, receipt: StripeQuotaFact | null
) {
  const rpc = source === 'stripe' ? 'sync_stripe_subscription' : 'sync_stripe_payment'
  // Old schema rolls forward independently of payment receipt enrichment.
  if (!receipt) return service.rpc(rpc, { p_snapshot: snapshot })
  const result = await service.rpc('ai_quota_sync_stripe', { p_source: source, p_snapshot: snapshot, p_fact: receipt })
  if (result.error?.code === 'PGRST202' || result.error?.code === '42883') {
    return service.rpc(rpc, { p_snapshot: snapshot })
  }
  return result
}
