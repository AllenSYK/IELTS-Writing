import type { SupabaseClient } from '@supabase/supabase-js'
import type { WritingQuestion } from '@/lib/ielts-questions'
import { parseStoredWritingRecord } from '@/lib/writing-records'
import type { WritingRecord } from '@/lib/writing-record-types'
import { buildSkillFeatures } from '@/lib/skill-mastery/features'
import {
  buildCanonicalQuestionId,
  buildShortQuestionCode,
  CANONICALIZATION_VERSION,
  computeQuestionFingerprint,
  canonicalIdentityForQuestion,
  normalizeCanonicalText,
  type QuestionSourceKind
} from './canonical'

export type SubmittedTaskCompletion = {
  taskType: 'task1' | 'task2'
  attemptId: string
  assessmentId: string | null
  completedAt: string
  sourceKind: QuestionSourceKind
  sourceQuestionId: string | null
  questionType: string
  trainingType?: string
  title: string
  promptLead: string
  promptDetail: string
  promptText: string
  chartSpec?: unknown
  mapSpec?: unknown
  processSpec?: unknown
  essay: string
}

function inferSourceKind(record: {
  questionSource?: string | null
  questionId?: string | null
  uploadedTaskId?: string | null
}): QuestionSourceKind {
  if (record.questionSource === 'user_upload' || record.uploadedTaskId) return 'private_upload'
  if (record.questionId && /^AI-T[12]-[0-9a-f]{64}$/.test(record.questionId)) return 'ai_generated'
  if (record.questionId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(record.questionId)) {
    return 'real_exam'
  }
  return 'authorized_public'
}

export function extractSubmittedTasksFromRecord(record: WritingRecord): SubmittedTaskCompletion[] {
  const completedAt = record.submittedAt || new Date().toISOString()

  if (record.taskType === 'mock' && record.components) {
    const tasks: SubmittedTaskCompletion[] = []
    for (const key of ['task1', 'task2'] as const) {
      const comp = record.components[key]
      if (!comp || !comp.essay?.trim()) continue
      const promptLead = comp.promptLead || comp.prompt || ''
      const promptDetail = comp.promptDetail || ''
      const promptText = [promptLead, promptDetail].filter(Boolean).join('\n').trim()
      if (!promptText && !comp.questionId) continue

      tasks.push({
        taskType: key,
        attemptId: record.id,
        assessmentId: comp.evaluation?.scoring?.assessmentId ?? null,
        completedAt,
        sourceKind: inferSourceKind({ questionId: comp.questionId }),
        sourceQuestionId: comp.questionId ?? null,
        questionType: comp.questionType || (key === 'task1' ? 'line_chart' : 'opinion'),
        trainingType: comp.trainingType,
        title: comp.title || record.title,
        promptLead,
        promptDetail,
        promptText,
        chartSpec: comp.chartSpec,
        mapSpec: comp.mapSpec,
        processSpec: comp.processSpec,
        essay: comp.essay
      })
    }
    return tasks
  }

  if (record.taskType === 'task1' || record.taskType === 'task2') {
    const essay = (record.originalEssay || record.essay || '').trim()
    if (!essay) return []
    const promptLead = record.promptLead || record.prompt || ''
    const promptDetail = record.promptDetail || ''
    const promptText = [promptLead, promptDetail].filter(Boolean).join('\n').trim()
    if (!promptText && !record.questionId) return []

    return [{
      taskType: record.taskType,
      attemptId: record.id,
      assessmentId: record.evaluation?.scoring?.assessmentId ?? null,
      completedAt,
      sourceKind: inferSourceKind({
        questionSource: record.questionSource,
        questionId: record.questionId,
        uploadedTaskId: record.uploadedTaskId
      }),
      sourceQuestionId: record.questionId ?? null,
      questionType: record.questionType || (record.taskType === 'task1' ? 'line_chart' : 'opinion'),
      trainingType: record.trainingType,
      title: record.title,
      promptLead,
      promptDetail,
      promptText,
      chartSpec: record.chartSpec,
      mapSpec: record.mapSpec,
      processSpec: record.processSpec,
      essay
    }]
  }

  return []
}

function isSchemaMissingError(error: unknown): boolean {
  const code = error && typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code) : ''
  return code === 'PGRST202' || code === '42883' || code === '42P01'
}

export async function recordWritingSubmissionCompletions(
  service: SupabaseClient,
  userId: string,
  record: WritingRecord
): Promise<{ recorded: string[]; schemaPending?: boolean }> {
  const tasks = extractSubmittedTasksFromRecord(record)
  const recorded: string[] = []

  for (const task of tasks) {
    let canonicalId: string | null = null

    // 1. Check if sourceQuestionId already maps to a canonical question via alias.
    if (task.sourceQuestionId) {
      const aliasLookup = await service
        .from('question_identity_aliases')
        .select('canonical_question_id')
        .eq('source_question_id', task.sourceQuestionId)
        .eq('source_kind', task.sourceKind)
        .maybeSingle()

      if (aliasLookup.error) {
        if (isSchemaMissingError(aliasLookup.error)) return { recorded, schemaPending: true }
      } else if (aliasLookup.data?.canonical_question_id) {
        canonicalId = String(aliasLookup.data.canonical_question_id)
      }
    }

    // 2. Otherwise compute canonical fingerprint and register/reuse atomically.
    if (!canonicalId && normalizeCanonicalText(task.promptText).length >= 10) {
      const fingerprint = computeQuestionFingerprint({
        taskType: task.taskType,
        questionType: task.questionType,
        trainingType: task.trainingType,
        promptLead: task.promptLead,
        promptDetail: task.promptDetail,
        promptText: task.promptText,
        chartSpec: task.chartSpec,
        mapSpec: task.mapSpec,
        processSpec: task.processSpec
      })
      const candidateId = buildCanonicalQuestionId(task.taskType, fingerprint)
      const shortCode = buildShortQuestionCode(task.taskType, fingerprint)
      const features = buildSkillFeatures({
        taskType: task.taskType,
        questionType: task.questionType as never,
        chartSpec: task.chartSpec as never,
        mapSpec: task.mapSpec as never,
        processSpec: task.processSpec as never
      })

      const register = await service.rpc('register_canonical_question', {
        p_canonical_question_id: candidateId,
        p_short_code: shortCode,
        p_fingerprint: fingerprint,
        p_canonicalization_version: CANONICALIZATION_VERSION,
        p_task_type: task.taskType,
        p_question_type: task.questionType,
        p_subtype: null,
        p_topic: null,
        p_difficulty: null,
        p_source_kind: task.sourceKind,
        p_is_shareable: false, // submissions alone never auto-publish unknown/private questions into shared pool
        p_is_valid: true,
        p_source_table: task.sourceKind === 'ai_generated' ? 'ai_writing_questions'
          : task.sourceKind === 'real_exam' ? 'past_paper_questions'
            : task.sourceKind === 'private_upload' ? 'uploaded_writing_tasks' : 'writing_records',
        p_source_record_id: task.sourceQuestionId,
        p_model_id: null,
        p_model_version: null,
        p_prompt_text: task.promptText,
        p_question_payload: {
          id: task.sourceQuestionId || candidateId,
          taskType: task.taskType,
          questionType: task.questionType,
          title: task.title,
          promptLead: task.promptLead,
          promptDetail: task.promptDetail,
          ...(task.chartSpec ? { chartSpec: task.chartSpec } : {}),
          ...(task.mapSpec ? { mapSpec: task.mapSpec } : {}),
          ...(task.processSpec ? { processSpec: task.processSpec } : {})
        },
        p_feature_vector: features,
        p_created_by: userId
      })

      if (register.error) {
        if (isSchemaMissingError(register.error)) return { recorded, schemaPending: true }
        throw register.error
      }

      const row = Array.isArray(register.data) ? register.data[0] : register.data
      canonicalId = row?.canonical_question_id ? String(row.canonical_question_id) : candidateId
    }

    if (!canonicalId) {
      const unmatched = await service.from('question_completion_backfill_unmatched').upsert({
        writing_record_id: record.id,
        user_id: userId,
        task_type: task.taskType,
        source_question_id: task.sourceQuestionId,
        reason: 'missing_canonical_identity'
      }, { onConflict: 'writing_record_id,task_type' })
      if (unmatched.error) throw unmatched.error
      continue
    }

    const completion = await service.rpc('record_user_question_completion', {
      p_user_id: userId,
      p_canonical_question_id: canonicalId,
      p_attempt_id: task.attemptId,
      p_task_type: task.taskType,
      p_assessment_id: task.assessmentId,
      p_source_kind: task.sourceKind,
      p_completed_at: task.completedAt
    })

    if (completion.error) {
      if (isSchemaMissingError(completion.error)) return { recorded, schemaPending: true }
      throw completion.error
    }

    recorded.push(canonicalId)
  }

  return { recorded }
}

export async function syncPendingWritingCompletion(service: SupabaseClient, userId: string, record: WritingRecord) {
  const result = await recordWritingSubmissionCompletions(service, userId, record)
  if (result.schemaPending) throw new Error('Question completion schema unavailable')
  const { error } = await service.from('pending_question_completions').delete()
    .eq('writing_record_id', record.id).eq('user_id', userId)
  if (error) throw error
}

export type UserCompletedQuestionSet = {
  canonicalIds: Set<string>
  sourceQuestionIds: Set<string>
  reservedCanonicalIds: Set<string>
  task2Prompts: Set<string>
}

export function excludesAutomaticQuestion(question: WritingQuestion, exclusions: UserCompletedQuestionSet) {
  const { canonicalQuestionId } = canonicalIdentityForQuestion(question)
  return exclusions.sourceQuestionIds.has(question.id) || exclusions.canonicalIds.has(canonicalQuestionId) ||
    exclusions.reservedCanonicalIds.has(canonicalQuestionId) ||
    (question.taskType === 'task2' && exclusions.task2Prompts.has(normalizeCanonicalText(
      [question.promptLead, question.promptDetail].filter(Boolean).join(' ')
    )))
}

export async function getUserCompletedQuestions(
  service: SupabaseClient,
  userId: string
): Promise<UserCompletedQuestionSet> {
  const pending = await service.from('pending_question_completions')
    .select('writing_record_id, writing_records!inner(record_data)').eq('user_id', userId)
    .order('created_at').limit(20)
    .overrideTypes<Array<{ writing_record_id: string; writing_records: { record_data: unknown } }>, { merge: false }>()
  if (pending.error) throw pending.error
  for (const entry of pending.data ?? []) {
    const record = parseStoredWritingRecord(entry.writing_records.record_data)
    if (!record || record.id !== entry.writing_record_id) throw new Error('Invalid pending writing record')
    await syncPendingWritingCompletion(service, userId, record)
  }
  if (pending.data?.length === 20) throw new Error('Question completions are still being processed')

  const { data, error } = await service.rpc('load_automatic_question_exclusions', { p_user_id: userId })
  if (error) throw error
  return {
    canonicalIds: new Set<string>(data.canonicalIds),
    sourceQuestionIds: new Set<string>(data.sourceQuestionIds),
    reservedCanonicalIds: new Set<string>(data.reservedCanonicalIds),
    task2Prompts: new Set((data.task2Prompts as string[]).map(normalizeCanonicalText))
  }
}

export type BackfillResult = {
  scannedRecords: number
  recordedCompletions: number
  unmatchedRecords: number
  nextCursor?: BackfillCursor
  schemaPending?: boolean
}

export type BackfillCursor = { submittedAt: string; id: string }

/**
 * Safely and idempotently backfills historical writing_records into user_question_completions.
 * Unmatchable historical rows are logged to question_completion_backfill_unmatched without guessing.
 */
export async function backfillHistoricalCompletions(
  service: SupabaseClient,
  options: { limit?: number; userId?: string; cursor?: BackfillCursor } = {}
): Promise<BackfillResult> {
  const limit = Math.max(1, Math.min(options.limit ?? 200, 1000))
  let query = service
    .from('writing_records')
    .select('id, user_id, task_type, title, prompt, original_essay, record_data, submitted_at')
    .in('processing_status', ['complete', 'partial'])
    .order('submitted_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(limit)

  if (options.userId) query = query.eq('user_id', options.userId)
  if (options.cursor) {
    const { submittedAt, id } = options.cursor
    query = query.or(`submitted_at.gt.${submittedAt},and(submitted_at.eq.${submittedAt},id.gt.${id})`)
  }
  const { data: rows, error } = await query
  if (error) throw error

  let scannedRecords = 0
  let recordedCompletions = 0
  let unmatchedRecords = 0

  for (const row of rows ?? []) {
    scannedRecords += 1
    if (!row.user_id) continue
    const data = (row.record_data && typeof row.record_data === 'object' ? row.record_data : {}) as Partial<WritingRecord>
    const record: WritingRecord = {
      id: String(row.id),
      deviceId: data.deviceId || 'backfill',
      taskType: (row.task_type as WritingRecord['taskType']) || data.taskType || 'task2',
      title: String(row.title || data.title || ''),
      prompt: String(row.prompt || data.prompt || ''),
      promptLead: data.promptLead,
      promptDetail: data.promptDetail,
      essay: String(row.original_essay || data.originalEssay || data.essay || ''),
      originalEssay: String(row.original_essay || data.originalEssay || data.essay || ''),
      submittedAt: String(row.submitted_at || data.submittedAt || new Date().toISOString()),
      durationSeconds: data.durationSeconds ?? 0,
      wordCount: data.wordCount ?? 0,
      evaluation: data.evaluation ?? ({} as WritingRecord['evaluation']),
      questionId: data.questionId,
      questionType: data.questionType,
      trainingType: data.trainingType,
      questionSource: data.questionSource,
      uploadedTaskId: data.uploadedTaskId,
      chartSpec: data.chartSpec,
      mapSpec: data.mapSpec,
      processSpec: data.processSpec,
      components: data.components
    }

    const tasks = extractSubmittedTasksFromRecord(record)
    if (tasks.length === 0) {
      unmatchedRecords += 1
      const fallbackTaskType: 'task1' | 'task2' = record.taskType === 'task1' ? 'task1' : 'task2'
      const insertUnmatched = await service
        .from('question_completion_backfill_unmatched')
        .upsert({
          writing_record_id: record.id,
          user_id: row.user_id,
          task_type: fallbackTaskType,
          source_question_id: record.questionId ?? null,
          reason: 'missing_prompt_or_essay'
        }, { onConflict: 'writing_record_id,task_type' })
      if (insertUnmatched.error && isSchemaMissingError(insertUnmatched.error)) {
        return { scannedRecords, recordedCompletions, unmatchedRecords, schemaPending: true }
      }
      continue
    }

    const result = await recordWritingSubmissionCompletions(service, String(row.user_id), record)
    if (result.schemaPending) {
      return { scannedRecords, recordedCompletions, unmatchedRecords, schemaPending: true }
    }
    recordedCompletions += result.recorded.length

    if (result.recorded.length < tasks.length) {
      unmatchedRecords += tasks.length - result.recorded.length
      for (const task of tasks) {
        if (normalizeCanonicalText(task.promptText).length < 10) {
          await service.from('question_completion_backfill_unmatched').upsert({
            writing_record_id: record.id,
            user_id: row.user_id,
            task_type: task.taskType,
            source_question_id: task.sourceQuestionId,
            reason: 'insufficient_prompt_fingerprint'
          }, { onConflict: 'writing_record_id,task_type' })
        }
      }
    }
  }

  const lastRow = rows?.length === limit ? rows.at(-1) : undefined
  return {
    scannedRecords,
    recordedCompletions,
    unmatchedRecords,
    nextCursor: lastRow ? { submittedAt: lastRow.submitted_at, id: lastRow.id } : undefined
  }
}
