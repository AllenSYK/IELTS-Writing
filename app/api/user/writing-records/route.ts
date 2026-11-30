import { drainAdaptiveLearning } from '@/lib/adaptive-learning/server'
import { getLearningTransferRestriction } from '@/lib/privacy-consents-server'
import { z } from 'zod'
import { after } from 'next/server'
import { json } from '@/lib/http'
import { createSupabaseServerClient, createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { getCurrentSupabaseUser } from '@/lib/web-license/auth'
import {
  prepareWritingRecordForServer,
  WritingRecordSelect,
  type WritingRecordRow,
  writingRecordFromRow
} from '@/lib/writing-record-persistence'
import { parseStoredWritingRecord } from '@/lib/writing-records'
import { validateMapSchemaStrict, MapSchemaValidationError } from '@/lib/validators/mapSchema'
import { measureGradingStage } from '@/lib/grading-performance'
import { storeWritingErrors } from '@/lib/error-notebook-persistence'
import { canSaveWritingSubmission } from '@/lib/trusted-writing-submission'
import { extractSubmittedTasksFromRecord, findWritingAttempt, syncPendingWritingCompletion } from '@/lib/shared-question-pool/completions'

/**
 * Validate any mapSpec fields within a writing record at the API write boundary.
 */
function validateRecordMapSpecs(record: unknown): { ok: true } | { ok: false; message: string } {
  if (!record || typeof record !== 'object') return { ok: true }
  const r = record as Record<string, unknown>

  // Check top-level mapSpec
  if (r.mapSpec && typeof r.mapSpec === 'object') {
    try {
      validateMapSchemaStrict(r.mapSpec)
    } catch (err) {
      const code = err instanceof MapSchemaValidationError ? err.code : 'INVALID_MAP_SCHEMA'
      return { ok: false, message: `Record contains invalid map schema: ${code}` }
    }
  }

  // Check components.task1.mapSpec and components.task2.mapSpec
  const components = r.components
  if (components && typeof components === 'object') {
    for (const key of ['task1', 'task2']) {
      const comp = (components as Record<string, unknown>)[key]
      if (!comp || typeof comp !== 'object') continue
      const c = comp as Record<string, unknown>
      if (!c.mapSpec || typeof c.mapSpec !== 'object') continue
      try {
        validateMapSchemaStrict(c.mapSpec)
      } catch (err) {
        const code = err instanceof MapSchemaValidationError ? err.code : 'INVALID_MAP_SCHEMA'
        return { ok: false, message: `Record component ${key} contains invalid map schema: ${code}` }
      }
    }
  }

  return { ok: true }
}

const SaveRecordSchema = z.object({
  record: z.unknown(),
  draftId: z.string().min(1).max(180).optional()
})

export async function GET() {
  const user = await getCurrentSupabaseUser()
  if (!user) {
    return json({ success: false, message: '请先登录' }, { status: 401 })
  }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .from('writing_records')
    .select(WritingRecordSelect)
    .eq('user_id', user.id)
    .order('submitted_at', { ascending: false })

  if (error) {
    return json({ success: false, message: '历史记录读取失败' }, { status: 500 })
  }

  return json({
    success: true,
    records: (data ?? []).map((row) => writingRecordFromRow(row as never)).filter(Boolean)
  })
}

export async function POST(request: Request) {
  const user = await getCurrentSupabaseUser()
  if (!user) {
    return json({ success: false, message: '请先登录' }, { status: 401 })
  }

  const restriction = await getLearningTransferRestriction(user.id)
  if (restriction) return restriction

  const parsed = SaveRecordSchema.safeParse(await request.json().catch(() => null))
  const record = parsed.success ? parseStoredWritingRecord(parsed.data.record) : null
  if (!record) {
    return json({ success: false, message: '写作记录格式不正确' }, { status: 400 })
  }

  const service = createSupabaseServiceRoleClient()
  let prepared = prepareWritingRecordForServer(user.id, record)

  const mapValidation = validateRecordMapSpecs(prepared.record)
  if (!mapValidation.ok) {
    return json({ success: false, code: 'INVALID_MAP_SCHEMA', message: mapValidation.message }, { status: 400 })
  }

  const { data: existing, error: lookupError } = await service.from('writing_records')
    .select(WritingRecordSelect).eq('user_id', user.id)
    .eq('request_id', prepared.row.request_id).maybeSingle().overrideTypes<WritingRecordRow, { merge: false }>()
  if (lookupError) return json({ success: false, message: '写作记录保存失败' }, { status: 500 })
  let previous = existing
  if (!previous) {
    const byId = await service.from('writing_records')
      .select(WritingRecordSelect).eq('user_id', user.id).eq('id', prepared.row.id).maybeSingle()
      .overrideTypes<WritingRecordRow, { merge: false }>()
    if (byId.error) return json({ success: false, message: '写作记录保存失败' }, { status: 500 })
    previous = byId.data
  }
  if (previous?.id && previous.id !== prepared.record.id) {
    prepared = prepareWritingRecordForServer(user.id, { ...prepared.record, id: previous.id })
  }
  if (!canSaveWritingSubmission(prepared.record, previous ? writingRecordFromRow(previous) : null)) {
    return json({ success: false, message: '批改结果未通过验证。' }, { status: 422 })
  }

  if (!previous) {
    const tasks = extractSubmittedTasksFromRecord(prepared.record)
    const signed = tasks.some(task => task.assessmentId)
    if (!signed && !(await Promise.all(tasks.map(task => findWritingAttempt(service, user.id, prepared.record.requestId, task)))).some(Boolean)) {
      return json({ success: false, message: '写作提交尚未经服务器确认。' }, { status: 422 })
    }
  }

  const { record: normalized, row } = prepared
  const fullyScored = row.processing_status !== 'failed' && (normalized.taskType !== 'mock'
    || Boolean(normalized.components?.task1?.evaluation && normalized.components?.task2?.evaluation))
  const submission = parsed.success && parsed.data.draftId && fullyScored
    ? { ...row, record_data: { ...normalized, submittedDraftId: parsed.data.draftId } }
    : row
  const { data, error } = await measureGradingStage({
    requestId: normalized.requestId || normalized.id,
    model: normalized.evaluation.model || 'unknown',
    stage: 'writing-record-storage',
    run: async () => {
      const table = service.from('writing_records')
      const write = previous
        ? table.update(submission).eq('id', previous.id).eq('user_id', user.id).eq('updated_at', previous.updated_at)
        : table.insert(submission)
      return await write.select(WritingRecordSelect)
        .single()
        .overrideTypes<WritingRecordRow, { merge: false }>()
    }
  })

  if (error) {
    const status = error.code === '23514' ? 422 : ['23505', 'PGRST116'].includes(error.code) ? 409 : 500
    return json({ success: false, message: '写作记录保存失败' }, { status })
  }

  const savedRecord = writingRecordFromRow(data) || normalized
  if (['complete', 'partial', 'failed'].includes(data.processing_status)) {
    try {
      await syncPendingWritingCompletion(service, user.id, savedRecord)
    } catch (completionError) {
      console.error('[shared-question-pool-completion]', { recordId: savedRecord.id, error: completionError })
    }
  }
  after(() => drainAdaptiveLearning(user.id))
  if (fullyScored && savedRecord.evaluation.overallBand) {
    after(async () => {
      try {
        await storeWritingErrors(createSupabaseServiceRoleClient(), user.id, savedRecord, data.updated_at)
      } catch (error) {
        console.error('[error-notebook-auto-collect]', { recordId: savedRecord.id, error })
      }
    })
  }

  return json({
    success: true,
    record: savedRecord
  })
}
