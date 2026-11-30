import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AiProviderError } from '@/lib/ai-provider'
import { assertAssessableEssay, gradingStageCount, type EssayEvaluationInput } from '@/lib/ielts-evaluation'
import { buildPrompt, type WritingQuestion } from '@/lib/ielts-questions'
import { writingVisualContext } from '@/lib/assessment-visual-context'
import { normalizeManagedDraftData, type DraftTask } from '@/lib/writing-drafts'
import { normalizeEvaluation } from '@/lib/writing-records'
import {
  canonicalIdentityForQuestion, hasTask1IdentityData, normalizeCanonicalText, normalizeTask1Prompt, type QuestionSourceKind
} from '@/lib/shared-question-pool/canonical'
import { registerQuestionIdentity } from '@/lib/shared-question-pool/identity'
import { builtInQuestionsFor, lookupQuestionSource, type QuestionSource } from '@/lib/shared-question-pool/sources'
import type { EssayEvaluation } from '@/lib/writing-record-types'

export type SubmissionLease = { userId: string; attemptId: string; leaseId: string }
type Submission = {
  input: EssayEvaluationInput
  attemptId: string | null
  lease?: SubmissionLease
  evaluation?: EssayEvaluation
  busy?: boolean
}

function sourceUnavailable() {
  return new AiProviderError('无法核对提交对应的题目，请从原草稿重新打开后重试。', 422, 'ai_submission_question_mismatch')
}

function normalizedPrompt(task: EssayEvaluationInput['taskType'], text: string) {
  return task === 'task1' ? normalizeTask1Prompt(text) : normalizeCanonicalText(text)
}

async function loadDraftTask(service: SupabaseClient, userId: string, input: EssayEvaluationInput): Promise<DraftTask | null> {
  if (!input.draftId) return null
  const { data, error } = await service.from('writing_drafts').select('draft_data,task_type')
    .eq('user_id', userId).eq('id', input.draftId).maybeSingle()
  if (error) throw error
  const draft = data && normalizeManagedDraftData(data.draft_data, data.task_type)
  if (draft?.kind === 'full_test') return draft[input.taskType]
  return draft?.kind === 'single' && data?.task_type === input.taskType ? draft.task : null
}

async function matchPreviousClientQuestion(
  service: SupabaseClient, input: EssayEvaluationInput
): Promise<QuestionSource | null> {
  const { data, error } = await service.from('canonical_questions')
    .select('question_payload,source_kind,source_table')
    .eq('task_type', input.taskType).eq('prompt_text', input.prompt?.trim()).eq('is_shareable', true).limit(25)
  if (error) throw error
  const candidates: QuestionSource[] = [
    ...builtInQuestionsFor(input.taskType).map(question => ({ question, kind: 'authorized_public' as const, table: 'built_in_questions' })),
    ...(data ?? []).map(row => ({ question: row.question_payload as WritingQuestion,
      kind: row.source_kind as QuestionSourceKind, table: row.source_table as string }))
  ]
  const matches = candidates.filter(({ question }) => normalizedPrompt(input.taskType, buildPrompt(question)) ===
    normalizedPrompt(input.taskType, input.prompt ?? ''))
  const distinct = new Map(matches.map(source => [canonicalIdentityForQuestion(source.question).fingerprint, source]))
  if (distinct.size === 1) return distinct.values().next().value ?? null
  if (distinct.size > 1) {
    const exact = [...distinct.values()].filter(({ question }) => writingVisualContext(question) === input.visualContext)
    if (exact.length === 1) return exact[0]
    throw sourceUnavailable()
  }
  return null
}

async function resolveSubmissionSource(service: SupabaseClient, userId: string, input: EssayEvaluationInput) {
  const prompt = input.prompt ?? ''
  if (normalizedPrompt(input.taskType, prompt).length < 10) throw sourceUnavailable()
  const draft = await loadDraftTask(service, userId, input)
  const questionId = input.questionId || draft?.questionId
  const source = questionId
    ? await lookupQuestionSource(service, userId, questionId)
    : await matchPreviousClientQuestion(service, input)
  if (source) {
    if (source.question.taskType !== input.taskType ||
      normalizedPrompt(input.taskType, buildPrompt(source.question)) !== normalizedPrompt(input.taskType, prompt)) {
      throw sourceUnavailable()
    }
    return { ...source, sourceId: source.question.id }
  }
  if (questionId?.startsWith('upload-')) throw sourceUnavailable()

  // Old editors could issue local-only questions. Recover the exact snapshot
  // from the owner's draft and keep the identity out of public inventory.
  const snapshotMatches = draft?.questionId === questionId &&
    normalizedPrompt(input.taskType, [draft?.promptLead, draft?.promptDetail].filter(Boolean).join('\n')) ===
      normalizedPrompt(input.taskType, prompt)
  const question: WritingQuestion = {
    id: questionId || '', taskType: input.taskType,
    title: (snapshotMatches && draft?.title) || '',
    promptLead: (snapshotMatches && draft?.promptLead) || prompt,
    promptDetail: (snapshotMatches && draft?.promptLead && draft.promptDetail) || '',
    questionType: ((snapshotMatches && draft?.questionType) || input.questionType ||
      (input.taskType === 'task2' ? 'opinion' : '')) as WritingQuestion['questionType'],
    trainingType: (snapshotMatches ? draft?.trainingType : undefined) as WritingQuestion['trainingType'],
    durationMinutes: input.taskType === 'task1' ? 20 : 40, wordTarget: input.taskType === 'task1' ? 150 : 250,
    ...(snapshotMatches && draft ? {
      chartSpec: draft.chartSpec as WritingQuestion['chartSpec'], mapSpec: draft.mapSpec as WritingQuestion['mapSpec'],
      processSpec: draft.processSpec as WritingQuestion['processSpec'],
      structuredData: draft.structuredData, image: draft.imageUrl
    } : {})
  }
  if (input.taskType === 'task1' && (!snapshotMatches || !hasTask1IdentityData(question))) throw sourceUnavailable()
  return { question, sourceId: null, kind: 'private_upload' as const, table: 'writing_submission_attempts' }
}

export async function beginWritingSubmissions(service: SupabaseClient, userId: string, inputs: EssayEvaluationInput[]) {
  for (const input of inputs) {
    assertAssessableEssay(input.essay)
    gradingStageCount(input)
  }
  const full = inputs.filter(input => input.phase !== 'quick')
  if (!full.length) return inputs.map(input => ({ input, attemptId: null } satisfies Submission)) as Submission[]
  const prepared = await Promise.all(full.map(async input => ({ input, source: await resolveSubmissionSource(service, userId, input) })))
  const registered = await Promise.all(prepared.map(async ({ input, source }) => {
    const { canonicalQuestionId } = await registerQuestionIdentity(service, {
      question: source.question, sourceKind: source.kind, sourceTable: source.table, sourceId: source.sourceId, userId
    })
    const key = createHash('sha256').update(JSON.stringify([
      input.draftId || null, canonicalQuestionId, input.essay, input.prompt || ''
    ])).digest('hex')
    return { input: { ...input, questionType: source.question.questionType,
      visualContext: writingVisualContext(source.question) ?? (source.kind === 'private_upload' ? undefined : input.visualContext) },
    task: { key, draftId: input.draftId || null, type: input.taskType, canonicalId: canonicalQuestionId,
      sourceQuestionId: source.sourceId ?? input.questionId ?? null, essay: input.essay, prompt: input.prompt || '', sourceKind: source.kind } }
  }))
  const leaseId = randomUUID()
  const { data, error } = await service.rpc('claim_writing_submission', {
    p_user_id: userId, p_lease_id: leaseId, p_tasks: registered.map(item => item.task)
  })
  if (error) throw error
  if (!Array.isArray(data) || data.length !== registered.length) throw new Error('Missing writing submission acknowledgment')
  const byTask = new Map(full.map((input, index) => [input.taskType, index]))
  return inputs.map((input): Submission => {
    const index = byTask.get(input.taskType)
    if (index === undefined) return { input, attemptId: null }
    const result = data[index]
    const attemptId = String(result.attemptId)
    if (result.status === 'graded') {
      const evaluation = normalizeEvaluation(result.evaluation)
      if (!evaluation?.scoring || !result.assessmentId) throw new Error('Invalid saved writing assessment')
      return { input, attemptId, evaluation: { ...evaluation, scoring: { ...evaluation.scoring, assessmentId: result.assessmentId } } }
    }
    if (result.status === 'busy') return { input, attemptId, busy: true }
    return { input: registered[index].input, attemptId, lease: { userId, attemptId, leaseId } }
  })
}

export async function releaseWritingSubmissions(service: SupabaseClient, submissions: Submission[]) {
  await Promise.all(submissions.flatMap(({ lease }) => lease ? [service.rpc('finish_writing_submission', {
    p_user_id: lease.userId, p_attempt_id: lease.attemptId, p_lease_id: lease.leaseId,
    p_evaluation: null, p_question_type: null, p_observations: null
  }).then(({ error }) => {
    if (error) console.error('[writing-submission-release]', error.code)
  })] : []))
}
