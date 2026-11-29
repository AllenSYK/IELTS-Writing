import { withAiOperation } from '@/lib/ai-gateway'
import { z } from 'zod'
import { json } from '@/lib/http'
import { isAnalysisExercise, type ErrorAssessmentMethod } from '@/lib/error-notebook-types'
import { assessErrorAnswer, generateErrorPractice, loadErrorExercise, ruleBasedErrorAssessment, signErrorReview } from '@/lib/error-notebook-review'
import { getLearningTransferRestriction } from '@/lib/privacy-consents-server'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { requireActiveWebLicense } from '@/lib/web-license/auth'

const Scope = z.object({
  writingRecordId: z.string().uuid().optional(),
  exerciseToken: z.string().max(50_000).optional()
})
const RequestSchema = z.discriminatedUnion('action', [
  Scope.extend({ action: z.literal('reference') }),
  Scope.extend({ action: z.literal('generate') }),
  Scope.extend({ action: z.literal('grade'), attemptId: z.string().uuid(), answer: z.string().trim().min(1).max(2500) })
])

export const maxDuration = 30

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const check = await requireActiveWebLicense()
  if (!check.ok) return json({ success: false, message: check.message }, { status: check.status })
  const id = z.string().uuid().safeParse((await params).id)
  const parsed = RequestSchema.safeParse(await request.json().catch(() => null))
  if (!id.success || !parsed.success) {
    return json({ success: false, message: '复习请求无效。' }, { status: 400 })
  }

  const body = parsed.data
  const userId = check.user.id
  const service = createSupabaseServiceRoleClient()
  const loaded = await loadErrorExercise(service, userId, id.data, body.writingRecordId, body.exerciseToken)
  if (loaded.code !== 'ready') {
    const errors = {
      missing: [404, '这条错题已不存在。'],
      archived: [409, '请恢复已归档错题后再练习。'],
      incomplete: [409, '这条错题目前仅提供解析。'],
      expired: [409, '专项题目已过期，请重新生成。'],
      unavailable: [503, '暂时无法加载题目，请重试。']
    } as const
    const [status, message] = errors[loaded.code]
    return json({ success: false, code: loaded.code, message }, { status })
  }
  const { category, exercise } = loaded
  if (body.action === 'reference') return json({ success: true, exercise })
  if (body.action === 'grade' && isAnalysisExercise(exercise.kind)) {
    return json({ success: false, message: '这道题适合通过解析回顾。' }, { status: 400 })
  }

  try {
    if (body.action === 'generate') {
      const restriction = await getLearningTransferRestriction(userId)
      if (restriction) return restriction
      const practice = await withAiOperation({ userId, request, eligible: true, eligibleUntil: check.activation.expires_at, feature: 'targeted_practice' },
        () => generateErrorPractice(category, exercise))
      const exerciseToken = signErrorReview({ kind: 'exercise', userId, patternId: id.data, exercise: practice })
      return json({ success: true, exercise: practice, exerciseToken })
    }

    const ruleResult = ruleBasedErrorAssessment(exercise, body.answer)
    // Fresh model-generated references still receive an independent rubric check.
    const ruleAssessment = body.exerciseToken && ruleResult?.result === 'correct' ? null : ruleResult
    if (!ruleAssessment) {
      const restriction = await getLearningTransferRestriction(userId)
      if (restriction) return restriction
    }
    const method = (ruleAssessment ? 'rules' : 'ai') satisfies ErrorAssessmentMethod
    const outcome = ruleAssessment ?? await withAiOperation({
      userId, request, eligible: true, eligibleUntil: check.activation.expires_at, feature: 'practice_feedback', operationId: body.attemptId
    }, () => assessErrorAnswer(category, exercise, body.answer))
    const token = signErrorReview({
      kind: 'assessment', userId, patternId: id.data, attemptId: body.attemptId, result: outcome.result, method
    })
    return json({ success: true, exercise, assessment: { ...outcome, method, token } })
  } catch {
    return json({
      success: false,
      code: 'AI_UNAVAILABLE',
      message: body.action === 'generate'
        ? '专项练习生成失败，请稍后重试。'
        : 'AI 暂时无法判定。你可以重试，或查看参考答案后自评。'
    }, { status: 502 })
  }
}
