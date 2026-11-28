import { after } from 'next/server'
import { z } from 'zod'
import { drainAdaptiveLearning } from '@/lib/adaptive-learning/server'
import { assertTrustedAdminMutationRequest } from '@/lib/admin/trusted-origin'
import { json } from '@/lib/http'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { requireActiveWebLicense } from '@/lib/web-license/auth'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { assertTrustedAdminMutationRequest(request) }
  catch { return json({ message: '请求来源无效。' }, { status: 403 }) }
  const check = await requireActiveWebLicense()
  if (!check.ok) return json({ message: check.message }, { status: check.status })
  const id = z.string().uuid().safeParse((await params).id)
  const body = z.object({ action: z.enum(['drill','skip']) }).safeParse(await request.json().catch(() => null))
  if (!id.success || !body.success) return json({ message: '任务参数无效。' }, { status: 400 })
  const { data, error } = await createSupabaseServiceRoleClient().rpc('adaptive_learning_task', {
    p_user: check.user.id, p_id: id.data, p_action: body.data.action
  })
  if (error) return json({ message: '暂时无法更新此任务，请重试。' }, { status: 503 })
  if (data?.status === 'missing') return json({ message: '未找到学习任务。' }, { status: 404 })
  after(() => drainAdaptiveLearning(check.user.id))
  if (data?.status !== 'ok') return json({ message: '此任务已结束或题目已变更，日历将更新。' }, { status: 409 })
  return json({ success: true, attemptId: data.attemptId ?? null })
}
