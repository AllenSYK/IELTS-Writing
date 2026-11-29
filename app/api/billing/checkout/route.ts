import { z } from 'zod'
import { json } from '@/lib/http'
import { assertTrustedAdminMutationRequest } from '@/lib/admin/trusted-origin'
import { getCurrentSupabaseUser } from '@/lib/web-license/auth'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { ensureBillingCustomer, findBillingCustomer } from '@/lib/billing/service'
import { billingErrorResponse, BillingError, checkoutOrigin, getStripe } from '@/lib/billing/stripe'
import { loadWebLicenseAccessSnapshot } from '@/lib/web-license/access'
import { membershipTiers, qrChannels } from '@/lib/billing/membership-offers'
import { findMembershipOrder, hasRenewingLegacySubscription, loadQrOrder, membershipOrderError, requireMembershipTestScope, type StoredMembershipOrder } from '@/lib/billing/membership-orders'
import { startMembershipStripeCheckout } from '@/lib/billing/membership-stripe'
import { billingScope, membershipStripeCheckoutEnabled } from '@/lib/billing/config'
import { TermsAgreementVersion } from '@/lib/legal-agreements'

export const runtime = 'nodejs'

const inputSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('order'), tier: z.enum(membershipTiers), method: z.enum(['stripe', 'qr']),
    requestId: z.string().uuid(), policyId: z.string().uuid(), channel: z.enum(qrChannels).optional(), termsConsent: z.literal(true)
  }).strict(),
  z.object({ action: z.literal('resume'), orderId: z.string().uuid() }).strict()
])

export async function POST(request: Request) {
  try {
    assertTrustedAdminMutationRequest(request)
    const user = await getCurrentSupabaseUser()
    if (!user) return json({ success: false, message: '请先登录。' }, { status: 401 })
    const input = inputSchema.safeParse(await request.json().catch(() => null))
    if (!input.success) return json({ success: false, message: '请选择会员档位和付款方式，并确认购买条款。' }, { status: 400 })
    const limit = await checkRateLimit(`billing-checkout:${user.id}`, { maxRequests: 10, windowSeconds: 60 })
    if (!limit.allowed) return rateLimitResponse(limit)

    const scope = requireMembershipTestScope()
    const service = createSupabaseServiceRoleClient()
    const snapshot = await loadWebLicenseAccessSnapshot(service, user.id)
    if (!snapshot.profile || snapshot.profile.role === 'admin' || snapshot.profile.license_status === 'suspended') {
      throw new BillingError('当前账号不能购买会员。', 403)
    }
    const selection = input.data
    let order: StoredMembershipOrder
    if (selection.action === 'resume') {
      order = await findMembershipOrder(service, user.id, selection.orderId, scope)
    } else {
      if (await hasRenewingLegacySubscription(service, user.id)) {
        throw new BillingError('你的历史订阅仍会续费，请先到会员中心管理订阅。', 409)
      }
      if (selection.method === 'stripe' && !membershipStripeCheckoutEnabled()) throw new BillingError('Stripe 测试付款尚未开放。')
      // Even a QR purchase must not overlap an existing Stripe renewal.
      const existing = await findBillingCustomer(service, user.id)
      if (existing) {
        for await (const subscription of getStripe().subscriptions.list({ customer: existing.stripe_customer_id, status: 'all', limit: 100 })) {
          if (!['canceled', 'incomplete_expired'].includes(subscription.status) && !subscription.cancel_at_period_end && !subscription.cancel_at) {
            throw new BillingError('你的历史订阅仍会续费，请先到会员中心管理订阅。', 409)
          }
        }
      }
      let customerId: string | null = null
      if (selection.method === 'stripe') {
        const account = await getStripe().accounts.retrieve(null)
        if (account.id !== billingScope()?.account) throw new BillingError('Stripe 账号配置不符。')
        customerId = (existing || await ensureBillingCustomer(service, user)).stripe_customer_id
      }
      const { data, error } = await service.rpc('membership_begin_order', {
        p_user: user.id, p_scope: scope, p_request: selection.requestId, p_tier: selection.tier,
        p_method: selection.method, p_channel: selection.channel || null, p_terms: TermsAgreementVersion,
        p_legacy_ends: snapshot.activation?.source === 'membership_order' ? null : snapshot.activation?.expires_at || null,
        p_customer: customerId, p_expected_policy: selection.policyId
      }).single<StoredMembershipOrder>()
      if (error) throw membershipOrderError(error)
      order = data
    }
    if (order.method === 'qr') return json({ success: true, qr: await loadQrOrder(service, order) })
    if (order.payment_state !== 'pending') throw new BillingError('订单正在核验，请在会员中心查看。', 409)
    return json({ success: true, url: await startMembershipStripeCheckout(service, order, checkoutOrigin(request)) })
  } catch (error) { return billingErrorResponse(error) }
}
