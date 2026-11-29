import { z } from 'zod'
import { json } from '@/lib/http'
import { adminApiError, requireAdminService } from '@/lib/web-license/admin-api'
import type { Drill } from '@/lib/skill-mastery/drills'

const idSchema = z.string().min(1).max(200)
const reviewSchema = z.object({
  id: idSchema, verdict: z.enum(['approved', 'needs_revision']), reason: z.string().trim().min(1).max(1000)
})

export async function GET(request: Request) {
  try {
    const { service } = await requireAdminService()
    const id = idSchema.safeParse(new URL(request.url).searchParams.get('id'))
    if (!id.success) return json({ message: '专项题标识无效。' }, { status: 400 })
    const [question, reviews] = await Promise.all([
      service.from('drill_questions').select('id,version,content').eq('id', id.data).maybeSingle(),
      service.from('admin_audit_logs').select('id,created_at,changed_fields').eq('resource_type', 'drill_question')
        .eq('action', 'review_drill').eq('resource_id', id.data).order('created_at', { ascending: false }).limit(20)
    ])
    if (question.error || reviews.error) throw question.error ?? reviews.error
    if (!question.data) return json({ message: '未找到专项题。' }, { status: 404 })
    const { stem, instructions, rubric, options, accepted } = question.data.content as Drill
    return json({ item: { id: id.data, version: question.data.version, stem, instructions, rubric, options, accepted }, reviews: reviews.data })
  } catch (error) { return adminApiError(error, '无法读取专项题审核记录。') }
}

export async function POST(request: Request) {
  try {
    const { user, service } = await requireAdminService(request)
    const parsed = reviewSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return json({ message: '请填写审核结论和理由。' }, { status: 400 })
    const { id, verdict, reason } = parsed.data
    const { data, error } = await service.from('drill_questions').select('version').eq('id', id).maybeSingle()
    if (error) throw error
    if (!data) return json({ message: '未找到专项题。' }, { status: 404 })
    const { error: auditError } = await service.from('admin_audit_logs').insert({
      admin_user_id: user.id, action: 'review_drill', resource_type: 'drill_question',
      resource_id: id, result: 'success', changed_fields: { verdict, reason, version: data.version }
    })
    if (auditError) throw auditError
    return json({ success: true })
  } catch (error) { return adminApiError(error, '无法保存专项题审核。') }
}
