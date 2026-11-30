import type { SupabaseClient } from '@supabase/supabase-js'
import type { WritingQuestion } from '@/lib/ielts-questions'
import { parseStoredWritingRecord } from '@/lib/writing-records'
import type { WritingRecord } from '@/lib/writing-record-types'
import {
  canonicalIdentityForQuestion, hasTask1IdentityData, normalizeCanonicalText, normalizeTask1Prompt,
  type CanonicalQuestionInput, type QuestionSourceKind
} from './canonical'
import { registerQuestionIdentity } from './identity'
import { lookupQuestionSource } from './sources'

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
  image?: string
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
        image: comp.imageUrl,
        essay: comp.essay
      })
    }
    return tasks
  }

  if (record.taskType === 'task1' || record.taskType === 'task2') {
    const essay = record.originalEssay || record.essay || ''
    if (!essay.trim()) return []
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
      image: record.imageUrl,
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
    const trusted = await findWritingAttempt(service, userId, record.requestId, task)
    if (trusted) {
      recorded.push(trusted.canonical_question_id)
      continue
    }

    const source = task.sourceQuestionId
      ? await lookupQuestionSource(service, userId, task.sourceQuestionId, true)
      : null
    const snapshot: WritingQuestion = {
      id: task.sourceQuestionId || task.attemptId, taskType: task.taskType, title: task.title,
      questionType: task.questionType as WritingQuestion['questionType'],
      trainingType: task.trainingType as WritingQuestion['trainingType'],
      promptLead: task.promptLead, promptDetail: task.promptDetail,
      chartSpec: task.chartSpec as WritingQuestion['chartSpec'], mapSpec: task.mapSpec as WritingQuestion['mapSpec'],
      processSpec: task.processSpec as WritingQuestion['processSpec'], image: task.image,
      durationMinutes: task.taskType === 'task1' ? 20 : 40, wordTarget: task.taskType === 'task1' ? 150 : 250
    }
    const normalized = task.taskType === 'task1' ? normalizeTask1Prompt : normalizeCanonicalText
    const snapshotHasVisual = hasTask1IdentityData(snapshot)
    const sourceMatches = source?.question.taskType === task.taskType
      && (!task.promptText || normalized(task.promptText) === normalized([source.question.promptLead, source.question.promptDetail].join(' ')))
      && (task.taskType === 'task2' || !snapshotHasVisual ||
        canonicalIdentityForQuestion(source.question).fingerprint === canonicalIdentityForQuestion(snapshot).fingerprint)

    let canonicalId: string | undefined
    if (task.taskType === 'task2' && task.sourceQuestionId && !source && task.sourceKind !== 'private_upload') {
      const alias = await service.from('question_identity_aliases').select('canonical_question_id')
        .eq('source_question_id', task.sourceQuestionId).eq('source_kind', task.sourceKind).maybeSingle()
      if (alias.error) {
        if (isSchemaMissingError(alias.error)) return { recorded, schemaPending: true }
        throw alias.error
      }
      // Retain older Task 2 aliases when the source row is unavailable.
      canonicalId = alias.data?.canonical_question_id
    }

    const question = sourceMatches ? source.question : snapshot
    const sourceKind = sourceMatches ? source.kind : task.sourceKind
    if (!canonicalId && normalized([question.promptLead, question.promptDetail].join(' ')).length >= 10 &&
      (task.taskType === 'task2' || hasTask1IdentityData(question))) {
      try {
        const identity = await registerQuestionIdentity(service, {
          question, sourceKind: sourceMatches ? source.kind : 'private_upload',
          sourceTable: sourceMatches ? source.table : 'writing_records',
          sourceId: sourceMatches ? source.question.id : null, userId
        })
        canonicalId = identity.canonicalQuestionId
      } catch (error) {
        if (isSchemaMissingError(error)) return { recorded, schemaPending: true }
        throw error
      }
    }

    if (!canonicalId) {
      const unmatched = await service.from('question_completion_backfill_unmatched').upsert({
        writing_record_id: record.id, user_id: userId, task_type: task.taskType, source_question_id: task.sourceQuestionId,
        reason: task.taskType === 'task1' ? 'missing_or_ambiguous_task1_visual' : 'missing_canonical_identity'
      }, { onConflict: 'writing_record_id,task_type' })
      if (unmatched.error) throw unmatched.error
      continue
    }

    const completion = await service.rpc('record_user_question_completion', {
      p_user_id: userId, p_canonical_question_id: canonicalId, p_attempt_id: task.attemptId,
      p_task_type: task.taskType, p_assessment_id: task.assessmentId, p_source_kind: sourceKind, p_completed_at: task.completedAt
    })
    if (completion.error) {
      if (isSchemaMissingError(completion.error)) return { recorded, schemaPending: true }
      throw completion.error
    }
    recorded.push(canonicalId)
  }

  return { recorded }
}

export async function findWritingAttempt(
  service: SupabaseClient, userId: string, draftId: string | undefined, task: SubmittedTaskCompletion
) {
  if (!task.assessmentId && !draftId) return null
  const query = () => service.from('writing_submission_attempts')
    .select('attempt_id,canonical_question_id,original_essay,prompt,source_question_id,assessment_id')
    .eq('user_id', userId).eq('task_type', task.taskType)
  const normalize = task.taskType === 'task1' ? normalizeTask1Prompt : normalizeCanonicalText
  const matches = (attempt: { original_essay: string; prompt: string; source_question_id: string | null }) =>
    attempt.original_essay === task.essay && normalize(attempt.prompt) === normalize(task.promptText) &&
    (!attempt.source_question_id || attempt.source_question_id === task.sourceQuestionId)
  if (task.assessmentId) {
    const result = await query().eq('assessment_id', task.assessmentId)
    if (result.error) throw result.error
    if (result.data.length) return result.data.find(matches) ?? null
  }
  if (!draftId) return null
  const result = await query().eq('draft_id', draftId).eq('original_essay', task.essay)
  if (result.error) throw result.error
  return result.data.find(matches) ?? null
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
  return (question.taskType === 'task2' && exclusions.sourceQuestionIds.has(question.id)) || exclusions.canonicalIds.has(canonicalQuestionId) ||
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
    canonicalIds: new Set<string>([
      ...data.canonicalIds,
      ...(data.legacyTask1 as CanonicalQuestionInput[] | undefined ?? [])
        .filter(hasTask1IdentityData).map(question => canonicalIdentityForQuestion(question).canonicalQuestionId)
    ]),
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
      requestId: data.requestId,
      trainingType: data.trainingType,
      questionSource: data.questionSource,
      uploadedTaskId: data.uploadedTaskId,
      chartSpec: data.chartSpec,
      mapSpec: data.mapSpec,
      processSpec: data.processSpec,
      imageUrl: data.imageUrl,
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
