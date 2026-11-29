import { z } from 'zod'
import { json } from '@/lib/http'
import { getCurrentSupabaseUser } from '@/lib/web-license/auth'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service'
import { loadWebLicenseAccessSnapshot } from '@/lib/web-license/access'
import { membershipOrderScope } from '@/lib/billing/config'
import { membershipSummary } from '@/lib/billing/membership'
import { orderSummaryColumns } from '@/lib/billing/membership-orders'
import { billingErrorResponse } from '@/lib/billing/stripe'

const pageSchema = z.coerce.number().int().min(1).max(10000)
const pageSize = 15

export async function GET(request: Request) {
  try {
    const user = await getCurrentSupabaseUser()
    if (!user) return json({ message: '请先登录。' }, { status: 401 })
    const page = pageSchema.safeParse(new URL(request.url).searchParams.get('page') || 1)
    if (!page.success) return json({ message: '无效页码。' }, { status: 400 })
    const service = createSupabaseServiceRoleClient()
    const scope = membershipOrderScope()
    const offset = (page.data - 1) * pageSize
    const [snapshot, orders] = await Promise.all([
      loadWebLicenseAccessSnapshot(service, user.id),
      scope ? service.from('membership_orders').select(orderSummaryColumns)
        .eq('scope', scope).eq('user_id', user.id).order('created_at', { ascending: false }).order('id')
        .range(offset, offset + pageSize) : { data: [], error: null }
    ])
    if (orders.error && !['PGRST205', '42P01'].includes(orders.error.code)) throw orders.error
    const rows = orders.data || []
    return json({ membership: membershipSummary(snapshot), orders: rows.slice(0, pageSize), hasMore: rows.length > pageSize, observedAt: new Date().toISOString() })
  } catch (error) { return billingErrorResponse(error) }
}
