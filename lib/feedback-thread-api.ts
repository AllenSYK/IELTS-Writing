import { z } from 'zod'
import { json } from '@/lib/http'
import { feedbackStatuses } from '@/lib/feedback-thread'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { assertTrustedAdminMutationRequest, getCurrentSupabaseUser, requireWebAdmin } from '@/lib/web-license/auth'

const command = z.object({
  eventId: z.string().uuid(),
  message: z.string().trim().min(1).max(4000).optional(),
  status: z.enum(feedbackStatuses).optional()
})

export async function handleFeedbackThread(request: Request, id: string, admin: boolean) {
  try {
    assertTrustedAdminMutationRequest(request)
    const user = admin ? (await requireWebAdmin()).user : await getCurrentSupabaseUser()
    if (!user) return json({ message: '请先登录。' }, { status: 401 })
    if (!z.string().uuid().safeParse(id).success) return json({ message: '未找到反馈。' }, { status: 404 })
    const service = createSupabaseServiceRoleClient()

    if (request.method === 'POST') {
      const parsed = command.safeParse(await request.json().catch(() => null))
      if (!parsed.success || (!admin && (parsed.data.status || !parsed.data.message)) ||
        (!parsed.data.message && !parsed.data.status)) {
        return json({ message: '请检查回复内容。' }, { status: 400 })
      }
      const { data, error } = await service.rpc('update_support_feedback_thread', {
        p_id: id, p_actor: user.id, p_admin: admin, p_event: parsed.data.eventId,
        p_message: parsed.data.message ?? null, p_status: parsed.data.status ?? null
      })
      if (error?.code === 'P0002') return json({ message: '未找到反馈。' }, { status: 404 })
      if (error?.code === '23514') return json({ message: '当前反馈无法执行该操作，请刷新后重试。' }, { status: 409 })
      if (error?.code === '42501') return json({ message: '无权执行该操作。' }, { status: 403 })
      if (error) throw error
      return json({ status: data })
    }

    let ticketQuery = service.from('support_feedback').select('id,message,status,resolution_note,created_at,handled_at').eq('id', id)
    if (!admin) ticketQuery = ticketQuery.eq('user_id', user.id)
    const { data: ticket, error } = await ticketQuery.maybeSingle()
    if (error) throw error
    if (!ticket) return json({ message: '未找到反馈。' }, { status: 404 })
    const { data: events, error: threadError } = await service.from('support_feedback_events')
      .select('id,actor_role,created_at,message,status').eq('feedback_id', id)
      .order('created_at', { ascending: true }).order('id', { ascending: true })
    if (threadError) throw threadError
    return json({ ticket, events: events ?? [] })
  } catch (error) {
    if (error instanceof Response) return json({ message: '无权查看或更新反馈。' }, { status: error.status })
    return json({ message: '反馈暂时无法读取或更新。' }, { status: 503 })
  }
}
