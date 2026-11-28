import { z } from 'zod'
import { json } from '@/lib/http'
import { adminApiError, requireAdminService } from '@/lib/web-license/admin-api'

export async function GET(request: Request) {
  try {
    const { service } = await requireAdminService()
    const userId = z.string().uuid().safeParse(new URL(request.url).searchParams.get('userId'))
    if (!userId.success) return json({ message: '用户标识无效。' }, { status: 400 })
    const { data, error } = await service.from('adaptive_learning_state')
      .select('version,applied_revision,calculated_day,calculated_at,snapshot')
      .eq('user_id', userId.data).maybeSingle()
    if (error) return json({ message: '诊断暂时无法读取。' }, { status: 503 })
    return data ? json({ diagnosis: data }) : json({ message: '暂无学习计划诊断。' }, { status: 404 })
  } catch (error) { return adminApiError(error, '无法读取学习诊断。') }
}
