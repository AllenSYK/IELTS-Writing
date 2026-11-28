import type Stripe from 'stripe'
import { billingScope } from '@/lib/billing/config'
import { essayReviewMetadata } from '@/lib/billing/essay-review-offer'
import { getStripe } from '@/lib/billing/stripe'

export const essayReviewReferencePattern = /^pi_[A-Za-z0-9]{1,157}$/

type PaymentStatus = Stripe.PaymentIntent.Status | 'verification_required' | 'refunded' | 'partially_refunded'
type PaymentCharge = Pick<Stripe.Charge, 'refunded' | 'amount_refunded' | 'disputed'>
type Payment = Pick<Stripe.PaymentIntent, 'id' | 'metadata' | 'livemode' | 'amount' | 'amount_received' | 'currency' | 'status' | 'created'> & {
  latest_charge: string | PaymentCharge | null
}

export function summarizeEssayReviewPayment(payment: Payment, livemode: boolean) {
  if (payment.livemode !== livemode || payment.metadata.application !== essayReviewMetadata.application ||
    payment.metadata.service !== essayReviewMetadata.service) return null

  const charge = typeof payment.latest_charge === 'object' ? payment.latest_charge : null
  let status: PaymentStatus = payment.status
  if (payment.status === 'succeeded') {
    if (charge?.refunded) status = 'refunded'
    else if (charge && charge.amount_refunded > 0) status = 'partially_refunded'
    else if (!charge || payment.amount_received !== payment.amount) status = 'verification_required'
  }

  return {
    reference: payment.id,
    createdAt: new Date(payment.created * 1000).toISOString(),
    amount: payment.amount,
    currency: payment.currency,
    status,
    refundedAmount: charge?.amount_refunded ?? 0,
    disputed: charge?.disputed ?? false,
  }
}

export async function loadAdminEssayReviewPayments({ reference, cursor }: { reference?: string; cursor?: string }) {
  const scope = billingScope()
  if (!scope) return null

  const stripe = getStripe()
  if (reference) {
    const payment = await stripe.paymentIntents.retrieve(reference, { expand: ['latest_charge'] }).catch((error: unknown) => {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'resource_missing') return null
      throw error
    })
    const record = payment && summarizeEssayReviewPayment(payment, scope.livemode)
    return { livemode: scope.livemode, records: record ? [record] : [], nextCursor: null }
  }

  const result = await stripe.paymentIntents.search({
    query: `metadata['application']:'${essayReviewMetadata.application}' AND metadata['service']:'${essayReviewMetadata.service}'`,
    limit: 20,
    page: cursor,
    expand: ['data.latest_charge'],
  })
  const records = result.data.map((payment) => summarizeEssayReviewPayment(payment, scope.livemode)).filter((record) => record !== null)
  return { livemode: scope.livemode, records, nextCursor: result.next_page }
}
