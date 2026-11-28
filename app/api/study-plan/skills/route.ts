import { after } from 'next/server'
import { drainAdaptiveLearning } from '@/lib/adaptive-learning/server'
import { z } from 'zod'
import { assertTrustedAdminMutationRequest } from '@/lib/admin/trusted-origin'
import { withAiOperation } from '@/lib/ai-gateway'
import { AiProviderError, apiStatusForAiError } from '@/lib/ai-provider'
import { json } from '@/lib/http'
import { getLearningTransferRestriction } from '@/lib/privacy-consents-server'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { requireActiveWebLicense } from '@/lib/web-license/auth'
import { ErrorPatterns, SkillsById, type SkillId } from '@/lib/skill-mastery/catalog'
import { chooseDrill, drillSession, gradeFreeDrill, loadDrill } from '@/lib/skill-mastery/drill-server'
import { gradeRuleDrill } from '@/lib/skill-mastery/drills'
import type { ErrorGroup, SkillState } from '@/lib/skill-mastery/workspace-types'

const Id = z.string().uuid()
const Skill = z.custom<SkillId>((value) => typeof value === 'string' && SkillsById.has(value))
const Pattern = z.string().refine((value) => SkillsById.has(value) || Object.hasOwn(ErrorPatterns, value))
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), skill: Skill, pattern: Pattern.optional(), previousId: Id.optional(), task: z.enum(['task1', 'task2']).optional() }),
  z.object({ action: z.literal('hint'), id: Id }),
  z.object({ action: z.literal('submit'), id: Id, answer: z.string().trim().min(1).max(5000) })
])
const Search = z.object({
  id: Id.optional(), record: Id.optional(), pattern: Pattern.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1)
})

export const maxDuration = 60

export async function GET(request: Request) {
  const access = await requireActiveWebLicense()
  if (!access.ok) return json({ message: access.message }, { status: access.status })
  const search = Search.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!search.success) return json({ message: '请求参数无效。' }, { status: 400 })
  const { id, record, pattern, page } = search.data
  const userId = access.user.id
  const db = createSupabaseServiceRoleClient()
  try {
    if (id) {
      const loaded = await loadDrill(db, userId, id)
      return loaded ? json({ session: drillSession(loaded.drill, loaded.attempt) })
        : json({ message: '未找到专项作答。' }, { status: 404 })
    }
    if (pattern) {
      let query = db.from('active_skill_errors').select(
        'id,essay_id,attempt_id,task_type,source_prompt,question_id,occurred_at,source_start,source_end,paragraph,original,correction,explanation,delete_suggestion',
        { count: 'exact' }).eq('user_id', userId).eq('pattern_id', pattern)
        .order('occurred_at', { ascending: false }).order('id', { ascending: false }).range((page - 1) * 20, page * 20 - 1)
      if (record) query = query.eq('essay_id', record)
      const { data, error, count } = await query
      if (error) throw new Error('Occurrence read failed')
      return json({ occurrences: data, total: count })
    }
    const [states, groups] = await Promise.all([
      db.rpc('read_writing_skills', { p_user: userId }).returns<SkillState[]>(),
      db.rpc('read_writing_error_groups', { p_user: userId, p_record: record ?? null }).returns<ErrorGroup[]>()
    ])
    if (states.error || groups.error) throw new Error('Workspace read failed')
    return json({ states: states.data, groups: groups.data, asOf: Date.now() })
  } catch {
    return json({ message: '暂时无法读取专项与复习记录。' }, { status: 503 })
  }
}

export async function POST(request: Request) {
  try {
    assertTrustedAdminMutationRequest(request)
  } catch {
    return json({ message: '请求来源无效。' }, { status: 403 })
  }
  const access = await requireActiveWebLicense()
  if (!access.ok) return json({ message: access.message }, { status: access.status })
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return json({ message: '请检查请求参数或填写有效作答。' }, { status: 400 })
  const input = parsed.data
  const userId = access.user.id
  const db = createSupabaseServiceRoleClient()

  try {
    if (input.action === 'start') {
      if (input.pattern) {
        const patternSkill = Object.hasOwn(ErrorPatterns, input.pattern) ? ErrorPatterns[input.pattern as keyof typeof ErrorPatterns][0] : input.pattern
        if (patternSkill !== input.skill) return json({ message: '知识点与技能不匹配。' }, { status: 400 })
      }
      const drill = await chooseDrill(db, userId, input.skill, input.pattern, input.previousId, input.task)
      if (!drill) return json({ message: '已完成此技能当前可用的题目。可以练习其他技能，或用新题写作验证迁移。' }, { status: 404 })
      // Store the same JSON shape across retries, including optional fields.
      const { data, error } = await db.rpc('open_writing_drill', { p_user: userId, p_question: drill, p_pattern: input.pattern ?? null })
      if (error) throw new Error('Drill start failed')
      return json({ session: drillSession(drill, data) })
    }

    const loaded = await loadDrill(db, userId, input.id)
    if (!loaded) return json({ message: '未找到专项作答。' }, { status: 404 })
    const { attempt, drill } = loaded
    if (input.action === 'hint') {
      const { data, error } = await db.rpc('hint_writing_drill', { p_user: userId, p_attempt: input.id })
      if (error) throw new Error('Hint write failed')
      return data ? json({ hint: drill.hint }) : json({ message: '首次作答已经锁定。' }, { status: 409 })
    }

    if (attempt.result) return json({ session: drillSession(drill, attempt) })
    if (drill.format === 'choice' && !drill.options?.includes(input.answer)) {
      return json({ message: '请选择题目提供的答案。' }, { status: 400 })
    }
    const ruleResult = gradeRuleDrill(drill, input.answer)
    if (!ruleResult) {
      const restriction = await getLearningTransferRestriction(userId)
      if (restriction) return restriction
    }
    const claim = await db.rpc('claim_writing_drill', { p_user: userId, p_attempt: input.id, p_answer: input.answer })
    if (claim.error) throw new Error('Drill claim failed')
    if (claim.data.status === 'complete') {
      return json({ session: drillSession(drill, { ...attempt, answer: claim.data.answer, result: claim.data.result }) })
    }
    if (claim.data.status !== 'claimed') {
      return json({ message: claim.data.status === 'pending' ? '首次作答正在评分，请稍后刷新。' : '首次作答已经锁定，请刷新后继续。' }, { status: 409 })
    }

    try {
      const lease = claim.data.lease as string
      const outcome = ruleResult ?? await withAiOperation({
        userId, feature: 'practice_feedback', eligible: true, eligibleUntil: access.activation.expires_at, operationId: lease
      }, () => gradeFreeDrill(drill, input.answer, lease))
      const finish = await db.rpc('finish_writing_drill', {
        p_user: userId, p_attempt: input.id, p_lease: lease, p_result: outcome
      })
      if (finish.error) throw new Error('Drill settlement failed')
      after(() => drainAdaptiveLearning(userId))
      return json({ session: drillSession(drill, { ...attempt, answer: input.answer, result: finish.data }) })
    } catch (error) {
      await db.rpc('release_writing_drill', { p_user: userId, p_attempt: input.id, p_lease: claim.data.lease })
      return json({ message: error instanceof AiProviderError ? error.message : '评分暂时失败，首次作答已保存，可以重试。' },
        { status: error instanceof AiProviderError ? apiStatusForAiError(error) : 503 })
    }
  } catch {
    return json({ message: '暂时无法保存专项进度。' }, { status: 503 })
  }
}
