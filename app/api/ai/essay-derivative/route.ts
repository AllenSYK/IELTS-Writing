import { withAiOperation } from '@/lib/ai-gateway'
import { getLearningTransferRestriction } from '@/lib/privacy-consents-server'
import { z } from 'zod'
import { AiProviderError, apiStatusForAiError } from '@/lib/ai-provider'
import { json } from '@/lib/http'
import { generateEssayDerivative } from '@/lib/ielts-derivatives'
import { createSupabaseServerClient, createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { requireActiveWebLicense } from '@/lib/web-license/auth'
import {
  prepareWritingRecordForServer,
  WritingRecordSelect,
  type WritingRecordRow,
  writingRecordFromRow
} from '@/lib/writing-record-persistence'

const RequestSchema = z.object({
  recordId: z.string().uuid(),
  kind: z.enum(['revised', 'model']),
  task: z.enum(['task1', 'task2']).optional(),
  targetBand: z.number().min(6).max(9).multipleOf(0.5).default(8)
})

export const maxDuration = 180

export async function POST(request: Request) {
  const check = await requireActiveWebLicense()
  if (!check.ok) {
    return json({ success: false, message: '请先登录并激活账号' }, { status: check.status })
  }

  const restriction = await getLearningTransferRestriction(check.user.id)
  if (restriction) return restriction

  const parsed = RequestSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return json({ success: false, message: '生成请求格式不正确' }, { status: 400 })
  }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .from('writing_records')
    .select(WritingRecordSelect)
    .eq('id', parsed.data.recordId)
    .eq('user_id', check.user.id)
    .maybeSingle().overrideTypes<WritingRecordRow, { merge: false }>()

  const record = data ? writingRecordFromRow(data) : null
  if (error || !data || !record) {
    return json({ success: false, message: '未找到对应写作记录' }, { status: 404 })
  }

  const task = parsed.data.task
  const component = task && record.taskType === 'mock' ? record.components?.[task] : undefined
  const source = record.taskType === 'mock'
    ? component?.evaluation && { ...record, ...component, evaluation: component.evaluation }
    : record
  if (!source?.evaluation.overallBand) return json({ success: false, message: '该任务暂无独立批改报告。' }, { status: 409 })

  const { kind, targetBand } = parsed.data
  const cached = kind === 'model'
    ? source.evaluation.modelExamples?.find((entry) => entry.targetBand === targetBand)?.text
    : source.evaluation.improvedEssay || source.evaluation.revisedEssay
  if (cached) return json({ success: true, text: cached, record, cached: true })

  try {
    const generated = await withAiOperation({
      userId: check.user.id, request, eligible: true, eligibleUntil: check.activation.expires_at, feature: kind === 'model' ? 'essay_example' : 'essay_rewrite'
    }, () => generateEssayDerivative(source, kind, targetBand))

    const evaluation = kind === 'revised'
      ? { ...source.evaluation, improvedEssay: generated.text, revisedEssay: generated.text,
          nextSteps: generated.nextSteps.length ? generated.nextSteps : source.evaluation.nextSteps }
      : { ...source.evaluation, modelExamples: [...(source.evaluation.modelExamples ?? []), {
          targetBand, text: generated.text, model: generated.model, provider: generated.provider, modelVersion: generated.modelVersion
        }] }
    const updated = task && component
      ? { ...record, components: { ...record.components, [task]: { ...component, evaluation } } }
      : { ...record, evaluation }
    const prepared = prepareWritingRecordForServer(check.user.id, updated)
    const saved = await createSupabaseServiceRoleClient().from('writing_records').update(prepared.row)
      .eq('id', record.id).eq('user_id', check.user.id).eq('updated_at', data.updated_at)
      .select('id').maybeSingle()
    if (saved.error) return json({ success: false, message: '生成内容保存失败。' }, { status: 500 })
    if (!saved.data) return json({ success: false, message: '报告已更新，请刷新后重试。' }, { status: 409 })
    return json({ success: true, text: generated.text, nextSteps: generated.nextSteps, record: prepared.record })
  } catch (error) {
    return json({
      success: false,
      message: error instanceof AiProviderError ? error.message : '生成失败，请稍后重试'
    }, { status: error instanceof AiProviderError ? apiStatusForAiError(error) : 502 })
  }
}
