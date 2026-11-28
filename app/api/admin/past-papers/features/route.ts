import { z } from 'zod'
import { adminApiError, requireAdminService } from '@/lib/web-license/admin-api'
import { json } from '@/lib/http'
import { QuestionFeatureVersion } from '@/lib/skill-mastery/features'
import { saveBankFeatures, SkillQuestionSelect, type BankQuestion } from '@/lib/skill-mastery/question-bank'

const Id = z.string().uuid()
const Hash = z.string().regex(/^[0-9a-f]{64}$/)
const Mutation = z.discriminatedUnion('action', [
  z.object({ action: z.literal('backfill'), cursor: Id.optional() }),
  z.object({ action: z.literal('review'), questionId: Id, sourceHash: Hash, status: z.enum(['approved', 'rejected']) }),
  z.object({
    action: z.literal('parameters'), p0: z.number().min(.01).max(.99), guess: z.number().min(.01).max(.49),
    slip: z.number().min(.01).max(.49), learn: z.number().min(0).max(1), half_life_days: z.number().min(1).max(3650)
  })
])

export async function GET(request: Request) {
  try {
    const { service } = await requireAdminService()
    const params = new URL(request.url).searchParams
    const page = z.coerce.number().int().min(1).max(10_000).catch(1).parse(params.get('page'))
    const status = z.enum(['pending', 'approved', 'rejected']).catch('pending').parse(params.get('status'))
    const [features, parameters] = await Promise.all([
      service.from('question_features').select('*, past_paper_questions(title,status,is_visible,updated_at)', { count: 'exact' })
        .eq('version', QuestionFeatureVersion).eq('review_status', status)
        .order('question_id').order('source_hash').range((page - 1) * 20, page * 20 - 1),
      service.from('skill_parameter_versions').select('version,p0,guess,slip,learn,half_life_days').order('version', { ascending: false }).limit(1).single()
    ])
    if (features.error || parameters.error) throw new Error('Feature or parameter read failed')
    return json({ items: features.data, total: features.count, parameters: parameters.data })
  } catch (error) {
    return adminApiError(error, '无法读取题目特征。')
  }
}

export async function POST(request: Request) {
  try {
    const { service, user } = await requireAdminService(request)
    const body = Mutation.safeParse(await request.json().catch(() => null))
    if (!body.success) return json({ message: '参数无效。' }, { status: 400 })
    const input = body.data
    if (input.action === 'parameters') {
      const { p0, guess, slip, learn, half_life_days } = input
      const { data, error } = await service.from('skill_parameter_versions')
        .insert({ p0, guess, slip, learn, half_life_days, created_by: user.id }).select('version').single()
      if (error) throw new Error('Parameter publication failed')
      return json({ version: data.version })
    }
    if (input.action === 'review') {
      const { data: current, error: lookupError } = await service.from('past_paper_questions')
        .select('updated_at').eq('id', input.questionId).maybeSingle()
      if (lookupError) throw new Error('Question lookup failed')
      if (!current) return json({ message: '原题已移除。' }, { status: 404 })
      const { data, error } = await service.from('question_features')
        .update({ review_status: input.status, reviewed_by: user.id, reviewed_at: new Date().toISOString() })
        .eq('version', QuestionFeatureVersion).eq('question_id', input.questionId)
        .eq('source_hash', input.sourceHash).eq('source_updated_at', current.updated_at)
        .eq('review_status', 'pending').select('question_id').maybeSingle()
      if (error) throw new Error('Feature review failed')
      return data ? json({ success: true }) : json({ message: '来源已变化或已审核，请刷新。' }, { status: 409 })
    }

    let query = service.from('past_paper_questions').select(SkillQuestionSelect)
      .eq('status', 'published').eq('is_visible', true).in('task_type', ['task1_academic', 'task1_general', 'task2'])
      .order('id').limit(50)
    if (input.cursor) query = query.gt('id', input.cursor)
    const { data, error } = await query.overrideTypes<BankQuestion[], { merge: false }>()
    if (error) throw new Error('Feature backfill read failed')
    const eligible = await saveBankFeatures(service, data)
    return json({ processed: data.length, eligible, nextCursor: data.length === 50 ? data.at(-1)?.id : null })
  } catch (error) {
    return adminApiError(error, '无法保存题目特征或能力参数。')
  }
}
