import { z } from 'zod'
import { json } from '@/lib/http'
import { billingScope } from '@/lib/billing/config'
import type { requireAdminService } from '@/lib/web-license/admin-api'

const GrantSchema = z.object({
  userId: z.string().uuid(),
  days: z.number().int().min(1).max(3650),
  grantKind: z.enum(['gift', 'manual']).optional(),
  reason: z.string().trim().min(2).max(500),
  requestId: z.string().uuid()
}).strict()

export function createMembershipGrantHandler(deps: {
  authorize: typeof requireAdminService
  errorResponse: (error: unknown, fallback: string) => Response
}) {
  return async function POST(request: Request) {
    try {
      const { service, user } = await deps.authorize(request)
      const parsed = GrantSchema.safeParse(await request.json().catch(() => null))
      if (!parsed.success) return json({ success: false, code: 'INVALID_INPUT', message: '请选择用户，填写1至3650天及赋予原因。' }, { status: 400 })
      const { userId, days, reason, requestId, grantKind } = parsed.data
      const target = await service.auth.admin.getUserById(userId)
      if (target.error || !target.data.user || target.data.user.deleted_at) {
        if (target.error && target.error.status !== 404) throw target.error
        return json({ success: false, code: 'USER_NOT_FOUND', message: '目标用户不存在。' }, { status: 404 })
      }
      if (target.data.user.banned_until && Date.parse(target.data.user.banned_until) > Date.now()) {
        return json({ success: false, code: 'ACCOUNT_DISABLED', message: '请先启用该用户账号。' }, { status: 409 })
      }
      const scope = billingScope()
      const { data, error } = await service.rpc(grantKind ? 'admin_grant_membership_classified' : 'admin_grant_membership', {
        p_actor_user_id: user.id, p_user_id: userId, p_days: days, p_reason: reason, p_request_id: requestId,
        p_stripe_account_id: scope?.account || null, p_livemode: scope?.livemode ?? null,
        ...(grantKind ? { p_grant_kind: grantKind } : {})
      })
      if (error) {
        const messages: Record<string, string> = {
          USER_NOT_FOUND: '目标用户不存在。', ACTOR_NOT_ADMIN: '管理员权限已失效，请重新登录。',
          ADMIN_MEMBERSHIP_NOT_ALLOWED: '管理员账号无需赋予普通会员权益。', ACCOUNT_DISABLED: '请先启用该用户账号。',
          GRANT_REQUEST_MISMATCH: '本次请求与之前提交的内容不一致，请重新打开赋予窗口。',
          INVALID_MEMBERSHIP_GRANT: '会员时长或赋予原因无效。'
        }
        const code = Object.keys(messages).find((key) => error.message.includes(key))
        if (code) return json({ success: false, code, message: messages[code] }, { status: code === 'USER_NOT_FOUND' ? 404 : code === 'ACTOR_NOT_ADMIN' ? 403 : 409 })
        throw error
      }
      return json({ success: true, entitlement: data })
    } catch (error) {
      return deps.errorResponse(error, '无法赋予会员权益')
    }
  }
}
