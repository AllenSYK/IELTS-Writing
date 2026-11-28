import assert from 'node:assert/strict'
import test from 'node:test'
import { essayReviewReferencePattern, summarizeEssayReviewPayment } from '@/lib/admin/essay-review-payments'
import { essayReviewMetadata } from '@/lib/billing/essay-review-offer'

const charge = { refunded: false, amount_refunded: 0, disputed: false }
const paid = {
  id: 'pi_testPayment',
  metadata: essayReviewMetadata,
  livemode: true,
  amount: 500,
  amount_received: 500,
  currency: 'gbp',
  status: 'succeeded' as const,
  created: 1_790_000_000,
  latest_charge: charge,
}

test('essay payment records match the app, service and active Stripe environment', () => {
  assert.equal(summarizeEssayReviewPayment(paid, true)?.status, 'succeeded')
  assert.equal(summarizeEssayReviewPayment(paid, false), null)
  assert.equal(summarizeEssayReviewPayment({ ...paid, metadata: { ...essayReviewMetadata, service: 'prepaid' } }, true), null)
  assert.equal(summarizeEssayReviewPayment({ ...paid, metadata: { ...essayReviewMetadata, application: 'other-app' } }, true), null)
})

test('an incomplete, disputed or refunded charge is distinguishable from a verified payment', () => {
  const status = (fields: Partial<Parameters<typeof summarizeEssayReviewPayment>[0]>) => summarizeEssayReviewPayment({ ...paid, ...fields }, true)?.status
  assert.equal(status({ status: 'processing' }), 'processing')
  assert.equal(status({ amount_received: 400 }), 'verification_required')
  assert.equal(status({ latest_charge: 'ch_unexpanded' }), 'verification_required')
  assert.equal(status({ latest_charge: { ...charge, refunded: true, amount_refunded: 500 } }), 'refunded')
  const partial = summarizeEssayReviewPayment({ ...paid, latest_charge: { ...charge, amount_refunded: 200, disputed: true } }, true)
  assert.equal(partial?.status, 'partially_refunded')
  assert.equal(partial?.refundedAmount, 200)
  assert.equal(partial?.disputed, true)
})

test('direct order lookup accepts only complete PaymentIntent references', () => {
  assert.equal(essayReviewReferencePattern.test('pi_123ABC'), true)
  for (const reference of ['pi_', 'cs_live_123ABC', 'pi_123_secret_ABC', `pi_${'a'.repeat(158)}`]) {
    assert.equal(essayReviewReferencePattern.test(reference), false)
  }
})
