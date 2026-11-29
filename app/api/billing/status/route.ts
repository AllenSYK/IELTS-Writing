import { json } from '@/lib/http'
import { getCurrentSupabaseUser } from '@/lib/web-license/auth'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service'
import { billingScope, hasPaidSubscriptionAccess } from '@/lib/billing/config'
import { billingErrorResponse } from '@/lib/billing/stripe'
import { loadWebLicenseAccessSnapshot } from '@/lib/web-license/access'
import { membershipSummary } from '@/lib/billing/membership'

export const runtime = 'nodejs'

export async function GET() {
  try {
    const user = await getCurrentSupabaseUser()
    if (!user) return json({ success: false, message: '请先登录。' }, { status: 401 })
    const service = createSupabaseServiceRoleClient()
    const scope = billingScope()
    const [snapshot, subscription] = await Promise.all([
      loadWebLicenseAccessSnapshot(service, user.id),
      scope ? service.from('stripe_billing_subscriptions')
        .select('status,billing_interval,paid_through,current_period_end,cancel_at_period_end,risk_hold,trial_offer,trial_end')
        .eq('user_id', user.id).eq('stripe_account_id', scope.account).eq('livemode', scope.livemode)
        .order('created_at', { ascending: false }).limit(1).maybeSingle() : { data: null, error: null }
    ])
    if (subscription.error) throw subscription.error
    const row = subscription.data
    return json({
      success: true, membership: membershipSummary(snapshot),
      canManage: Boolean(row && row.trial_offer !== 'no_card' && process.env.STRIPE_PORTAL_CONFIGURATION_ID?.trim()),
      subscription: row ? { ...row, hasAccess: hasPaidSubscriptionAccess(row) } : null
    })
  } catch (error) { return billingErrorResponse(error) }
}
