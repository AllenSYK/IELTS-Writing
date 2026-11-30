import { billingScope } from '@/lib/billing/config'
import { quotaWindows } from '@/lib/ai-quota-public'
import { json } from '@/lib/http'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service'
import { getCurrentSupabaseUser } from '@/lib/web-license/auth'

export async function GET() {
  const user = await getCurrentSupabaseUser()
  if (!user) return json({ error: 'NOT_AUTHENTICATED' }, { status: 401 })

  const service = createSupabaseServiceRoleClient()
  const { data, error } = await service.rpc('ai_quota_snapshot', { p_user: user.id, p_scope: billingScope() ?? {} })
  if (error || !data) return json({ error: 'QUOTA_UNAVAILABLE' }, { status: 503 })
  if (data.state === 'legacy') {
    const grant = await service.rpc('legacy_unlimited_ai_until', { p_user: user.id })
    if (!grant.error && typeof grant.data === 'string') {
      return json({ state: 'legacy_unlimited', periodEndsAt: grant.data })
    }
  }
  if (data.state !== 'metered') return json({ state: data.state === 'inactive' ? 'inactive' : 'legacy' })

  return json({
    state: 'metered',
    periodEndsAt: data.periodEndsAt,
    windows: Object.fromEntries(quotaWindows.map(([key]) => [key, {
      usedPercent: data.windows[key].usedPercent,
      recoversAt: data.windows[key].recoversAt
    }]))
  })
}
