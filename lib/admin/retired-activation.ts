import { json } from '@/lib/http'
import { adminApiError, requireAdminService } from '@/lib/web-license/admin-api'

export async function retiredAdminActivation(request: Request) {
  try {
    await requireAdminService(request)
    return json({ success: false, code: 'ACTIVATION_RETIRED', message: '管理端已统一使用会员管理，请前往 Stripe 会员与权益页面。', redirectTo: '/admin/memberships' }, { status: 410 })
  } catch (error) {
    return adminApiError(error, '无法访问会员管理')
  }
}
