import { billingScope } from './config'
import { essayReviewMetadata, essayReviewOffer, essayReviewPrice } from './essay-review-offer'
import { checkoutPresentation } from './presentation'
import { BillingError, getStripe, objectId } from './stripe'

export function essayReviewCheckoutEnabled() {
  return process.env.STRIPE_ESSAY_REVIEW_TEST_ENABLED === 'true' && billingScope()?.livemode === false
    && process.env.VERCEL_ENV !== 'production'
}

export async function startEssayReviewCheckout(origin: string, attempt: string) {
  if (!essayReviewCheckoutEnabled()) throw new BillingError('单次作文批改付款暂未开放。')
  const { name, amount, currency, path } = essayReviewOffer
  const session = await getStripe().checkout.sessions.create({
    ...(origin.startsWith('https:') ? checkoutPresentation(origin) : { locale: 'zh' }),
    mode: 'payment',
    line_items: [{
      price_data: {
        currency,
        unit_amount: amount,
        product_data: { name, description: '单次作文批改的 Stripe 测试支付。' }
      },
      quantity: 1
    }],
    metadata: essayReviewMetadata,
    payment_intent_data: { metadata: essayReviewMetadata, description: name },
    adaptive_pricing: { enabled: false },
    integration_identifier: 'ielts-essay-review-gvktmaqs',
    success_url: `${origin}${path}?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}${path}?checkout=canceled`,
    custom_text: { submit: { message: `单次支付 ${essayReviewPrice}，仅使用 Stripe 测试付款资料。` } }
  }, { idempotencyKey: `ielts-essay-review:${attempt}` })
  if (!session.url || session.status !== 'open') throw new BillingError('请返回服务页面重新开始付款。')
  return session.url
}

export async function readEssayReviewPayment(sessionId: string) {
  const scope = billingScope()
  if (!essayReviewCheckoutEnabled() || !scope || !/^cs_test_[A-Za-z0-9]+$/.test(sessionId) || sessionId.length > 160) return null
  const session = await getStripe().checkout.sessions.retrieve(sessionId).catch((error: unknown) => {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'resource_missing') return null
    throw error
  })
  if (!session || session.livemode !== scope.livemode || session.mode !== 'payment' ||
    session.metadata?.application !== essayReviewMetadata.application || session.metadata?.service !== essayReviewMetadata.service ||
    session.currency !== essayReviewOffer.currency || session.amount_total !== essayReviewOffer.amount ||
    session.amount_subtotal !== essayReviewOffer.amount) return null

  const reference = objectId(session.payment_intent)
  if (session.status === 'complete' && session.payment_status === 'paid' && reference) {
    return { status: 'paid', reference } as const
  }
  if (session.status === 'complete') return { status: 'pending' } as const
  return { status: 'unpaid' } as const
}
