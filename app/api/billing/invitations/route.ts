import { json } from '@/lib/http'
import { getCurrentSupabaseUser } from '@/lib/web-license/auth'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service'
import { membershipOrderScope } from '@/lib/billing/config'
import { billingErrorResponse } from '@/lib/billing/stripe'

export async function GET() {
  try {
    const user = await getCurrentSupabaseUser()
    if (!user) return json({ message: '请先登录。' }, { status: 401 })
    const service = createSupabaseServiceRoleClient()
    const { data, error } = await service.rpc('membership_invitation_summary', { p_user: user.id, p_scope: membershipOrderScope() })
    if (error) throw error
    return json(data)
  } catch (error) { return billingErrorResponse(error) }
}
