import { getLearningTransferRestriction } from '@/lib/privacy-consents-server'
import { z } from 'zod'
import { json } from '@/lib/http'
import { generateEssayDerivative } from '@/lib/ielts-derivatives'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { requireActiveWebLicense } from '@/lib/web-license/auth'
import {
  prepareWritingRecordForServer,
  WritingRecordSelect,
  writingRecordFromRow
} from '@/lib/writing-record-persistence'

const RequestSchema = z.object({
  recordId: z.string().uuid(),
  kind: z.enum(['revised', 'model']),
  task: z.enum(['task1', 'task2']).optional()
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
    .maybeSingle()

  const record = data ? writingRecordFromRow(data as never) : null
  if (error || !record) {
    return json({ success: false, message: '未找到对应写作记录' }, { status: 404 })
  }

  const task = parsed.data.task
  const component = task && record.taskType === 'mock' ? record.components?.[task] : undefined
  const source = record.taskType === 'mock'
    ? component?.evaluation && { ...record, ...component, evaluation: component.evaluation }
    : record
  if (!source) return json({ success: false, message: '该任务暂无独立批改报告。' }, { status: 409 })

  try {
    const generated = await generateEssayDerivative(source, parsed.data.kind)
    const evaluation = {
      ...source.evaluation,
      ...(parsed.data.kind === 'revised'
        ? {
            improvedEssay: generated.text,
            revisedEssay: generated.text,
            nextSteps: generated.nextSteps,
            suggestions: generated.nextSteps
          }
        : { modelEssay: generated.text }),
      provider: generated.provider,
      model: generated.model
    }
    const updated = task && component
      ? { ...record, components: { ...record.components, [task]: { ...component, evaluation } } }
      : { ...record, evaluation }
    const prepared = prepareWritingRecordForServer(check.user.id, updated)
    const { error: updateError } = await supabase
      .from('writing_records')
      .update(prepared.row)
      .eq('id', record.id)
      .eq('user_id', check.user.id)

    if (updateError) throw updateError
    return json({
      success: true,
      text: generated.text,
      nextSteps: generated.nextSteps,
      record: prepared.record
    })
  } catch (error) {
    return json({
      success: false,
      message: error instanceof Error ? error.message : '生成失败，请稍后重试'
    }, { status: 502 })
  }
}
