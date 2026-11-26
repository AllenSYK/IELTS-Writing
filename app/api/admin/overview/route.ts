import { loadAdminBillingCounts } from '@/lib/admin/membership-data'
import { json } from '@/lib/http'
import { adminApiError, requireAdminService } from '@/lib/web-license/admin-api'

export async function GET() {
  try {
    const { service } = await requireAdminService()
    const [users, recent, billing] = await Promise.all([
      service.from('profiles').select('id', { count: 'exact', head: true }),
      service.from('profiles').select('id, email, phone, role, created_at').order('created_at', { ascending: false }).limit(6),
      loadAdminBillingCounts(service)
    ])
    if (users.error) throw users.error
    if (recent.error) throw recent.error
    return json({ success: true, stats: { totalUsers: users.count || 0 }, billing, recentUsers: recent.data || [] })
  } catch (error) { return adminApiError(error, '无法加载管理总览') }
}
