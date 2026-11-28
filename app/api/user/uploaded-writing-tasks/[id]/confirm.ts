import { z } from 'zod'
import { json } from '@/lib/http'
import { getCurrentSupabaseUser } from '@/lib/web-license/auth'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { pastPaperPracticeReadiness } from '@/lib/past-paper-readiness'
import { WebSource } from '@/lib/question-bank/source-metadata'
import { questionFeatures } from '@/lib/question-bank/fingerprints'
import { confirmedPrivateQuestion, PrivateQuestionText, readRecognizedQuestion } from '@/lib/question-bank/private-upload'

const Confirmation = z.object({
  questionText: PrivateQuestionText,
  allowReview: z.boolean().default(false),
  sourceUrl: WebSource.optional()
})

export async function confirmUpload(request: Request, id: string) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return json({ success: false, message: '请从写作页面提交。' }, { status: 403 })
  }
  const user = await getCurrentSupabaseUser()
  if (!user) return json({ success: false, message: '请先登录' }, { status: 401 })
  const input = Confirmation.safeParse(await request.json().catch(() => null))
  if (!input.success || !z.string().uuid().safeParse(id).success) {
    return json({ success: false, message: '请检查正文长度和来源网址。' }, { status: 400 })
  }

  const service = createSupabaseServiceRoleClient()
  const { data: row, error } = await service.from('writing_task_uploads')
    .select('status, task_type, parse_result, storage_path, confirmed_question')
    .eq('id', id).eq('user_id', user.id).gt('expires_at', new Date().toISOString()).maybeSingle()
  if (error) return json({ success: false, message: '题目读取失败，请重试。' }, { status: 503 })
  if (row?.status === 'confirmed' && row.confirmed_question) {
    return json({ success: true, redirectUrl: `/write/${row.task_type}?customTask=${id}` })
  }
  const recognized = readRecognizedQuestion(row?.parse_result)
  if (!row || row.status !== 'parsed' || !recognized) {
    return json({ success: false, message: '题目预览不存在或已过期。' }, { status: 404 })
  }

  const { questionText, allowReview, sourceUrl } = input.data
  if (recognized.taskType === 'task2') {
    const check = pastPaperPracticeReadiness({ taskType: 'task2', questionText })
    if (!check.ready) return json({ success: false, message: check.message }, { status: 422 })
  }
  const question = confirmedPrivateQuestion(id, recognized, questionText, Boolean(row.storage_path))
  const visualType = question.chartSpec?.kind ?? (question.processSpec ? 'process' : question.mapSpec ? 'map' : null)
  const features = allowReview ? questionFeatures({
    taskType: recognized.taskType === 'task1_general_letter' ? 'task1_general' : recognized.taskType,
    questionText,
    task1VisualTypes: visualType ? [visualType] : [],
    task1VisualData: visualType ? { format: 'question-bank-v1', chart: question.chartSpec, process: question.processSpec, map: question.mapSpec } : null,
    task2QuestionType: question.taskType === 'task2' ? question.questionType : null
  }) : null
  const saved = await service.rpc('confirm_question_upload', {
    p_user: user.id, p_upload: id, p_question: question, p_features: features, p_source_url: allowReview ? sourceUrl ?? null : null
  })
  if (saved.error || !saved.data) return json({ success: false, message: '确认题目失败，请重试。' }, { status: 409 })
  return json({ success: true, redirectUrl: `/write/${question.taskType}?customTask=${id}` })
}
