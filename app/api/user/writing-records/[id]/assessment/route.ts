import { after } from 'next/server'
import { drainAdaptiveLearning } from '@/lib/adaptive-learning/server'
import { z } from 'zod'
import { withAiOperation } from '@/lib/ai-gateway'
import { AiProviderError, apiStatusForAiError } from '@/lib/ai-provider'
import { json } from '@/lib/http'
import { EssayEvaluationInputSchema, evaluateEssayWithAi } from '@/lib/ielts-evaluation'
import { getLearningTransferRestriction } from '@/lib/privacy-consents-server'
import { createSupabaseServerClient, createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { getCurrentSupabaseUser, requireActiveWebLicense } from '@/lib/web-license/auth'
import { issueWritingAssessment } from '@/lib/writing-assessment-server'
import { combineMockEvaluation, partialMockEvaluation } from '@/lib/writing-evaluation'
import { prepareWritingRecordForServer, WritingRecordSelect, writingRecordFromRow, type WritingRecordRow } from '@/lib/writing-record-persistence'

export const maxDuration = 300

const RecordID = z.string().uuid()
const RequestSchema = z.object({ task: z.enum(['task1', 'task2']).optional() })
type Context = { params: Promise<{ id: string }> }

export async function GET(_request: Request, { params }: Context) {
  const user = await getCurrentSupabaseUser()
  if (!user) return json({ success: false }, { status: 401 })
  const id = RecordID.safeParse((await params).id)
  if (!id.success) return json({ success: false }, { status: 400 })

  const { data, error } = await createSupabaseServiceRoleClient().from('writing_assessments')
    .select('id, assessment_version, task_type, occurred_at, scoring:evaluation->scoring, model:evaluation->>model')
    .eq('user_id', user.id).eq('essay_id', id.data)
    .order('assessment_version', { ascending: false })
  if (error) return json({ success: false, message: '无法读取批改版本。' }, { status: 500 })
  return json({ success: true, versions: data })
}

export async function POST(request: Request, { params }: Context) {
  const check = await requireActiveWebLicense()
  if (!check.ok) return json({ success: false, message: '需要有效会员权益。' }, { status: check.status })
  const restriction = await getLearningTransferRestriction(check.user.id)
  if (restriction) return restriction

  const id = RecordID.safeParse((await params).id)
  const body = RequestSchema.safeParse(await request.json().catch(() => null))
  if (!id.success || !body.success) return json({ success: false, message: '重新批改请求无效。' }, { status: 400 })

  const db = await createSupabaseServerClient()
  const { data, error } = await db.from('writing_records').select(WritingRecordSelect)
    .eq('id', id.data).eq('user_id', check.user.id).maybeSingle()
    .overrideTypes<WritingRecordRow, { merge: false }>()
  if (error) return json({ success: false, message: '无法读取报告。' }, { status: 500 })
  const record = data ? writingRecordFromRow(data as never) : null
  if (!record || !data) return json({ success: false, message: '未找到报告。' }, { status: 404 })
  const task = record.taskType === 'mock' ? body.data.task : record.taskType
  const component = record.taskType === 'mock' && task ? record.components?.[task] : undefined
  const source = record.taskType === 'mock' ? component : record
  if (!task || !source) return json({ success: false, message: '未找到任务原文。' }, { status: 409 })

  const visual = source.chartSpec ?? source.processSpec ?? source.mapSpec
  const encoded = task === 'task1' && visual ? JSON.stringify(visual) : ''
  const input = EssayEvaluationInputSchema.safeParse({
    taskType: task,
    essay: component ? component.essay : record.originalEssay ?? record.essay,
    prompt: source.prompt,
    questionType: source.questionType,
    visualContext: encoded && encoded.length <= 24_000 ? encoded : undefined
  })
  if (!input.success) return json({ success: false, message: '此原文无法重新批改。' }, { status: 422 })

  try {
    const evaluation = await withAiOperation({
      userId: check.user.id, request, eligible: true, eligibleUntil: check.activation.expires_at
    }, () => evaluateEssayWithAi(input.data, { cacheScope: check.user.id, regrade: true }))
    const graded = await issueWritingAssessment(check.user.id, input.data, evaluation)
    const updated = { ...record }
    if (component) {
      updated.components = { ...record.components, [task]: { ...component, evaluation: graded } }
      const first = updated.components.task1
      const second = updated.components.task2
      updated.evaluation = first?.evaluation && second?.evaluation
        ? combineMockEvaluation(first.evaluation, second.evaluation, first.essay)
        : partialMockEvaluation(graded, task === 'task1' ? 'task2' : 'task1')
    } else {
      updated.evaluation = graded
      updated.annotationVersion = graded.annotationVersion
    }

    const prepared = prepareWritingRecordForServer(check.user.id, updated)
    const saved = await createSupabaseServiceRoleClient().from('writing_records').update(prepared.row)
      .eq('id', id.data).eq('user_id', check.user.id).eq('updated_at', data.updated_at)
      .select(WritingRecordSelect).maybeSingle()
    if (saved.error) return json({ success: false, message: '新版批改未保存。' }, { status: 500 })
    if (!saved.data) return json({ success: false, message: '报告已更新，请刷新后重试。' }, { status: 409 })
    after(() => drainAdaptiveLearning(check.user.id))
    return json({ success: true, record: writingRecordFromRow(saved.data as never) })
  } catch (caught) {
    if (caught instanceof AiProviderError) {
      return json({ success: false, code: caught.code, message: caught.message },
        { status: caught.code === 'ai_essay_unassessable' ? 422 : apiStatusForAiError(caught) })
    }
    return json({ success: false, message: '暂时无法完成重新批改。' }, { status: 503 })
  }
}
