import { z } from 'zod'
import { json } from '@/lib/http'
import { isAnalysisExercise } from '@/lib/error-notebook-types'
import { loadErrorExercise, readErrorReviewToken } from '@/lib/error-notebook-review'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { requireActiveWebLicense } from '@/lib/web-license/auth'

const Scope = z.object({
  writingRecordId: z.string().uuid().optional(),
  exerciseToken: z.string().max(50_000).optional()
})

const ReviewSchema = z.object({ attemptId: z.string().uuid() }).and(z.union([
  z.object({ assessmentToken: z.string().min(1).max(3000) }),
  Scope.extend({ method: z.literal('self'), result: z.enum(['correct', 'incorrect']) }),
  Scope.extend({ method: z.literal('knowledge') })
]))

type RouteContext = { params: Promise<{ id: string }> }

export async function POST(request: Request, { params }: RouteContext) {
  const check = await requireActiveWebLicense()
  if (!check.ok) return json({ success: false, message: check.message }, { status: check.status })

  const id = z.string().uuid().safeParse((await params).id)
  const parsed = ReviewSchema.safeParse(await request.json().catch(() => null))
  if (!id.success || !parsed.success) return json({ success: false, message: '复习记录格式无效。' }, { status: 400 })

  const body = parsed.data
  const userId = check.user.id
  const service = createSupabaseServiceRoleClient()
  let selection: { method: 'rules' | 'ai' | 'self' | 'knowledge'; result: 'correct' | 'partial' | 'incorrect' | 'attempted' }

  if ('assessmentToken' in body) {
    const token = readErrorReviewToken(body.assessmentToken, userId, id.data)
    if (token?.kind !== 'assessment' || token.attemptId !== body.attemptId) {
      return json({ success: false, code: 'ASSESSMENT_EXPIRED', message: '本次判定已过期，请重新判定。' }, { status: 409 })
    }
    selection = { method: token.method, result: token.result }
  } else {
    const loaded = await loadErrorExercise(service, userId, id.data, body.writingRecordId, body.exerciseToken)
    if (loaded.code === 'unavailable') return json({ success: false, message: '暂时无法保存复习，请重试。' }, { status: 503 })
    if (loaded.code !== 'ready' || isAnalysisExercise(loaded.exercise.kind) !== (body.method === 'knowledge')) {
      return json({ success: false, message: '这道题当前无法保存该复习方式。' }, { status: 409 })
    }
    selection = { method: body.method, result: body.method === 'self' ? body.result : 'attempted' }
  }

  const { data, error } = await service.rpc('save_error_notebook_review', {
    p_user_id: userId, p_pattern_id: id.data, p_attempt_id: body.attemptId,
    p_method: selection.method, p_result: selection.result, p_score: null
  })
  if (!error && data) return json({ success: true, ...data })

  const conflict = error?.code === 'PT409' || error?.code === '23505'
  const status = error?.code === 'PT404' ? 404 : conflict ? 409 : 503
  return json({
    success: false,
    message: status === 404 ? '这条错题已不存在。' : status === 409
      ? '当前错题状态或作答记录已变更，请刷新后再试。'
      : '复习进度保存失败，作答还在，请重试保存。'
  }, { status })
}

export async function PATCH(request: Request, { params }: RouteContext) {
  const check = await requireActiveWebLicense()
  if (!check.ok) return json({ success: false, message: check.message }, { status: check.status })

  const id = z.string().uuid().safeParse((await params).id)
  const body = z.object({ archived: z.boolean() }).safeParse(await request.json().catch(() => null))
  if (!id.success || !body.success) return json({ success: false, message: '请求无效。' }, { status: 400 })

  const { data, error } = await createSupabaseServiceRoleClient().rpc('set_error_notebook_archived', {
    p_user_id: check.user.id, p_pattern_id: id.data, p_archive: body.data.archived
  })
  if (error || !data) {
    const status = error?.code === 'PT404' ? 404 : 503
    return json({ success: false, message: status === 404 ? '这条错题已不存在。' : '状态更新失败，请重试。' }, { status })
  }
  return json({ success: true, status: data })
}
