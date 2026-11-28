import { randomUUID } from 'node:crypto'
import { quotaChangeSchema } from '@/lib/ai-quota-admin'
import { json } from '@/lib/http'
import { adminApiError, requireAdminService } from '@/lib/web-license/admin-api'

export async function GET(request: Request) {
  try {
    const { service } = await requireAdminService(request)
    const { data, error } = await service.rpc('ai_quota_admin_snapshot')
    if (error) return json({ message: '暂时无法读取额度配置。' }, { status: 503 })
    return json(data)
  } catch (error) {
    return adminApiError(error, '暂时无法读取额度配置。')
  }
}

export async function POST(request: Request) {
  try {
    const { user, service } = await requireAdminService(request)
    const parsed = quotaChangeSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return json({ message: '请检查必填字段、金额和时间格式。' }, { status: 400 })
    const { data, error } = await service.rpc('ai_quota_admin_change', {
      p_actor: user.id, p_request_id: randomUUID(), p_change: parsed.data
    })
    if (!error) return json(data)
    const messages: Record<string, string> = {
      AI_QUOTA_POLICY_INVALID: '请检查预算、费率、周期天数和滚动系数。',
      AI_QUOTA_NOT_PUBLISHABLE: '利润边界或完整模考预留校验未通过。请预览并调整草稿。',
      AI_QUOTA_VERSION_CONFLICT: '版本状态已变化，或该模型已核验。请刷新后再试。',
      AI_QUOTA_BILLING_MISMATCH: '周期、账号或金额与已确认订单不一致。'
    }
    const message = messages[error.message]
    return json({ message: message || '额度配置暂时无法保存。' }, { status: message ? 409 : 503 })
  } catch (error) {
    return adminApiError(error, '额度配置暂时无法保存。')
  }
}
