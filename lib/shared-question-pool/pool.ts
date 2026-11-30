import { randomBytes, randomInt, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { WritingQuestion } from '@/lib/ielts-questions'
import type { PromptGenerationInput } from '@/lib/writing-prompt-generation'
import { resolvePromptRandomness } from '@/lib/prompt-request-selection'
import { normalizeTask2Topic } from '@/lib/writing-options'
import { AiResponseError } from '@/lib/ai-provider'
import { numberAiWritingQuestion } from '@/lib/ai-writing-question-bank'
import { buildSkillFeatures } from '@/lib/skill-mastery/features'
import {
  CANONICALIZATION_VERSION,
  canonicalIdentityForQuestion,
  findNearDuplicateCandidates,
  normalizeCanonicalText
} from './canonical'
import { excludesAutomaticQuestion, getUserCompletedQuestions } from './completions'
import { validateQuestionForSharedPool } from './validator'

export type SharedPoolResult = {
  question: WritingQuestion
  canonicalQuestionId: string
  shortCode: string
  reused: boolean
  aiCalls: number
}

// Single-flight deduplication per (userId, taskType, selection) to prevent double-click races.
const inflightRequests = new Map<string, Promise<SharedPoolResult>>()

function buildSingleFlightKey(userId: string, input: PromptGenerationInput): string {
  return JSON.stringify([
    userId,
    input.taskType,
    input.selection.task1ChartType,
    input.selection.task1Subtype,
    input.selection.task2EssayType,
    input.selection.task2Topic
  ])
}

async function logPoolEvent(
  service: SupabaseClient,
  event: {
    userId: string
    eventType: 'hit' | 'generated' | 'invalid_rejected' | 'duplicate_rejected' | 'exhausted_failed'
    taskType: 'task1' | 'task2'
    canonicalQuestionId?: string | null
    selection: PromptGenerationInput['selection']
    reused: boolean
    aiCallCount: number
    detail?: string
  }
) {
  try {
    await service.from('shared_question_pool_events').insert({
      user_id: event.userId,
      event_type: event.eventType,
      task_type: event.taskType,
      canonical_question_id: event.canonicalQuestionId ?? null,
      selection: event.selection,
      reused: event.reused,
      ai_call_count: event.aiCallCount,
      detail: event.detail ?? null
    })
  } catch {
    // Pool telemetry never breaks user question delivery.
  }
}

async function recordNearDuplicates(
  service: SupabaseClient,
  canonicalId: string,
  taskType: 'task1' | 'task2',
  promptText: string
) {
  try {
    const { data } = await service
      .from('canonical_questions')
      .select('canonical_question_id, prompt_text')
      .eq('task_type', taskType)
      .eq('status', 'active')
      .neq('canonical_question_id', canonicalId)
      .order('created_at', { ascending: false })
      .limit(120)

    const candidates = findNearDuplicateCandidates(
      promptText,
      canonicalId,
      (data ?? []).map((row) => ({
        canonicalQuestionId: String(row.canonical_question_id),
        promptText: String(row.prompt_text ?? '')
      }))
    )

    for (const candidate of candidates) {
      const [first, second] = canonicalId < candidate.canonicalQuestionId
        ? [canonicalId, candidate.canonicalQuestionId]
        : [candidate.canonicalQuestionId, canonicalId]
      await service.from('question_duplicate_candidates').upsert({
        canonical_question_id: first,
        candidate_canonical_question_id: second,
        similarity_score: candidate.similarity,
        shared_tokens: candidate.sharedTokens,
        review_status: 'pending'
      }, { onConflict: 'canonical_question_id,candidate_canonical_question_id', ignoreDuplicates: true })
    }
  } catch {
    // Near-duplicate candidate detection is non-blocking audit enrichment.
  }
}

async function selectOrGenerateInternal({
  service,
  userId,
  input,
  generate,
  modelMeta
}: {
  service: SupabaseClient
  userId: string
  input: PromptGenerationInput
  generate: (input: PromptGenerationInput) => Promise<WritingQuestion>
  modelMeta?: () => { modelId?: string | null; modelVersion?: string | null }
}): Promise<SharedPoolResult> {
  const { taskType, selection } = input
  const questionType = taskType === 'task1' ? selection.task1ChartType : selection.task2EssayType
  const subtype = taskType === 'task1' ? selection.task1Subtype : null
  const topic = taskType === 'task2' ? selection.task2Topic : null

  // Exclude recently shown prompts from current session ("换一题") plus completed canonical IDs.
  const excludedTexts = new Set(
    (input.excludePromptSummaries ?? [])
      .map((item) => item.questionText ? normalizeCanonicalText(item.questionText) : '')
      .filter((text) => text.length >= 10)
  )
  const excludeCanonicalIds: string[] = []
  let completed = await getUserCompletedQuestions(service, userId)

  async function drawFromPool(): Promise<SharedPoolResult | null> {
    for (;;) {
      const startId = `${taskType === 'task1' ? 'Q-T1-' : 'Q-T2-'}${randomBytes(32).toString('hex')}`
      const draw = await service.rpc('draw_shared_pool_question', {
        p_user_id: userId,
        p_task_type: taskType,
        p_question_type: questionType === 'random' ? null : questionType,
        p_subtype: subtype && subtype !== 'random' ? subtype : null,
        p_topic: topic && topic !== 'random' ? topic : null,
        p_source_kind: 'ai_generated',
        p_start_id: startId,
        p_exclude_canonical_ids: excludeCanonicalIds
      })
      if (draw.error) throw draw.error

      const drawnRow = Array.isArray(draw.data) ? draw.data[0] : draw.data
      if (!drawnRow?.question_payload) return null

      const candidateCanonicalId = String(drawnRow.canonical_question_id)
      const candidateQuestion = drawnRow.question_payload as WritingQuestion
      const candidatePromptNorm = normalizeCanonicalText(
        [candidateQuestion.promptLead, candidateQuestion.promptDetail].filter(Boolean).join('\n')
      )

      if (excludeCanonicalIds.includes(candidateCanonicalId)) throw new Error('Shared question draw returned an excluded result')
      if (excludedTexts.has(candidatePromptNorm) || excludesAutomaticQuestion(candidateQuestion, completed)) {
        excludeCanonicalIds.push(candidateCanonicalId)
        await releaseReservation(candidateCanonicalId)
        continue
      }

      const validation = validateQuestionForSharedPool(candidateQuestion, {
        expectedTaskType: taskType,
        selection,
        sourceKind: 'ai_generated'
      })
      if (validation.ok) {
        // Best-effort sync with legacy ai_writing_question_usage so legacy study-plan readers recognize issued AI IDs.
        try {
          await service.from('ai_writing_question_usage').upsert({
            user_id: userId,
            question_id: candidateQuestion.id
          }, { onConflict: 'user_id,question_id', ignoreDuplicates: true })
        } catch {
          // Non-blocking legacy mirror.
        }
        await logPoolEvent(service, {
          userId,
          eventType: 'hit',
          taskType,
          canonicalQuestionId: candidateCanonicalId,
          selection,
          reused: true,
          aiCallCount: 0
        })
        return {
          question: candidateQuestion,
          canonicalQuestionId: candidateCanonicalId,
          shortCode: String(drawnRow.short_code),
          reused: true,
          aiCalls: 0
        }
      }
      excludeCanonicalIds.push(candidateCanonicalId)
      await releaseReservation(candidateCanonicalId)
    }
  }

  async function releaseReservation(canonicalId: string) {
    const result = await service.rpc('release_shared_question_reservation', {
      p_user_id: userId, p_canonical_question_id: canonicalId
    })
    if (result.error) throw result.error
  }

  const cached = await drawFromPool()
  if (cached) return cached

  // The database coordinates cold misses across application instances.
  const leaseArgs = { p_key: buildSingleFlightKey('', input), p_owner: randomUUID() }
  for (const waitMs of [0, 200, 500, 1000]) {
    if (waitMs) {
      await delay(waitMs)
      const published = await drawFromPool()
      if (published) return published
    }
    const lease = await service.rpc('claim_shared_question_generation', leaseArgs)
    if (lease.error) throw lease.error
    if (!lease.data) continue
    try {
      completed = await getUserCompletedQuestions(service, userId)
      return await drawFromPool() ?? await generateNewQuestion()
    } finally {
      try {
        const release = await service.rpc('release_shared_question_generation', leaseArgs)
        if (release.error) console.error('[shared-question-generation-release]', release.error.code)
      } catch {
        // The database expires leases left behind by interrupted requests.
      }
    }
  }
  throw new AiResponseError('同类题目正在生成，请稍后重试。', 'ai_prompt_unavailable')

  async function generateNewQuestion(): Promise<SharedPoolResult> {
    // Resolve random choices only after all matching pool inventory has been considered.
    const generationSelection = resolvePromptRandomness(taskType, selection, randomInt)
    const generatedSubtype = taskType === 'task1' && generationSelection.task1Subtype !== 'random'
      ? generationSelection.task1Subtype : null
    let exclude = input.excludePromptSummaries ?? []
    let aiCalls = 0
    let lastReason = 'ai_prompt_repeated'

    for (let attempt = 0; attempt < 2; attempt++) {
      aiCalls += 1
      const generated = await generate({ ...input, selection: generationSelection, excludePromptSummaries: exclude })
      const validation = validateQuestionForSharedPool(generated, {
        expectedTaskType: taskType,
        selection: generationSelection,
        sourceKind: 'ai_generated'
      })

      if (!validation.ok) {
        lastReason = validation.reason
        await logPoolEvent(service, {
          userId,
          eventType: 'invalid_rejected',
          taskType,
          selection,
          reused: false,
          aiCallCount: 1,
          detail: validation.reason
        })
        if (validation.reason === 'selection_composition_mismatch') {
          throw new AiResponseError('暂时没有可用的双饼图题目，请重试或选择另一种图表组合。', 'ai_prompt_subtype_unavailable')
        }
        if (validation.reason === 'local_template_not_ai') {
          throw new AiResponseError('AI 出题服务当前未返回合格新题，请稍后重试。', 'ai_prompt_unavailable')
        }
        continue
      }

      const numbered = numberAiWritingQuestion(generated)
      const identity = canonicalIdentityForQuestion(numbered)

      // Permanently exclude if user already completed this canonical question (even across sources!).
      if (excludesAutomaticQuestion(numbered, completed)) {
        lastReason = 'completed_duplicate'
        await logPoolEvent(service, {
          userId,
          eventType: 'duplicate_rejected',
          taskType,
          canonicalQuestionId: identity.canonicalQuestionId,
          selection,
          reused: false,
          aiCallCount: 1,
          detail: 'already_completed_by_user'
        })
        exclude = [{ questionText: `${numbered.promptLead}\n${numbered.promptDetail}` }, ...exclude]
        continue
      }

      const promptText = [numbered.promptLead, numbered.promptDetail].filter(Boolean).join('\n').trim()
      const resolvedTopic = taskType === 'task2'
        ? (generationSelection.task2Topic !== 'random' ? generationSelection.task2Topic : normalizeTask2Topic(numbered.topic))
        : null
      const meta = modelMeta?.() ?? {}
      const features = buildSkillFeatures(numbered)

      // Persist immediately into canonical_questions (shared asset ready for other users!) + legacy ai_writing_questions.
      const registered = await service.rpc('register_canonical_question', {
        p_canonical_question_id: identity.canonicalQuestionId,
        p_short_code: identity.shortCode,
        p_fingerprint: identity.fingerprint,
        p_canonicalization_version: CANONICALIZATION_VERSION,
        p_task_type: numbered.taskType,
        p_question_type: numbered.questionType,
        p_subtype: generatedSubtype,
        p_topic: resolvedTopic && resolvedTopic !== 'random' ? resolvedTopic : null,
        p_difficulty: 0.5,
        p_source_kind: 'ai_generated',
        p_is_shareable: true,
        p_is_valid: true,
        p_source_table: 'ai_writing_questions',
        p_source_record_id: numbered.id,
        p_model_id: meta.modelId ?? null,
        p_model_version: meta.modelVersion ?? null,
        p_prompt_text: promptText,
        p_question_payload: numbered,
        p_feature_vector: features,
        p_created_by: userId
      })

      if (registered.error) throw registered.error
      const regRow = Array.isArray(registered.data) ? registered.data[0] : registered.data
      const canonicalQuestionId = regRow?.canonical_question_id ? String(regRow.canonical_question_id) : identity.canonicalQuestionId
      const shortCode = regRow?.short_code ? String(regRow.short_code) : identity.shortCode

      const reservation = await service.rpc('reserve_shared_pool_question', {
        p_user_id: userId, p_canonical_question_id: canonicalQuestionId
      })
      if (reservation.error) throw reservation.error
      if (!reservation.data) {
        lastReason = 'canonical_unavailable'
        await logPoolEvent(service, {
          userId,
          eventType: 'duplicate_rejected',
          taskType,
          canonicalQuestionId,
          selection,
          reused: false,
          aiCallCount: 1,
          detail: 'canonical_match_unavailable'
        })
        exclude = [{ questionText: promptText }, ...exclude]
        continue
      }

      // Keep legacy ai_writing_questions table synchronized for existing readers/adaptive library.
      const selectionTag = taskType === 'task1'
        ? generatedSubtype
        : (resolvedTopic && resolvedTopic !== 'random' ? resolvedTopic : null)
      try {
        await service.from('ai_writing_questions').upsert({
          id: numbered.id,
          task_type: numbered.taskType,
          question_type: numbered.questionType,
          selection_tag: selectionTag,
          question: numbered
        }, { onConflict: 'id', ignoreDuplicates: true })
        await service.from('ai_writing_question_usage').upsert({
          user_id: userId,
          question_id: numbered.id
        }, { onConflict: 'user_id,question_id', ignoreDuplicates: true })
      } catch {
        // Legacy mirror is best-effort; canonical_questions is authoritative.
      }

      await recordNearDuplicates(service, canonicalQuestionId, numbered.taskType, promptText)
      await logPoolEvent(service, {
        userId,
        eventType: 'generated',
        taskType,
        canonicalQuestionId,
        selection,
        reused: false,
        aiCallCount: 1
      })

      return {
        question: numbered,
        canonicalQuestionId,
        shortCode,
        reused: false,
        aiCalls
      }
    }

    await logPoolEvent(service, {
      userId,
      eventType: 'exhausted_failed',
      taskType,
      selection,
      reused: false,
      aiCallCount: 0,
      detail: lastReason
    })
    throw new AiResponseError('模型未生成新的未完成题目，请调整条件或稍后重试。', 'ai_prompt_repeated')
  }
}

export async function selectOrGenerateSharedQuestion(args: {
  service: SupabaseClient
  userId: string
  input: PromptGenerationInput
  generate: (input: PromptGenerationInput) => Promise<WritingQuestion>
  modelMeta?: () => { modelId?: string | null; modelVersion?: string | null }
}): Promise<SharedPoolResult> {
  const key = buildSingleFlightKey(args.userId, args.input)
  const existing = inflightRequests.get(key)
  if (existing) return existing

  const promise = selectOrGenerateInternal(args).finally(() => {
    if (inflightRequests.get(key) === promise) inflightRequests.delete(key)
  })
  inflightRequests.set(key, promise)
  return promise
}
