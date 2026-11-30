import { randomInt } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { buildLocalGeneratedQuestion, buildPrompt } from '@/lib/ielts-questions'
import type { PromptGenerationInput } from '@/lib/writing-prompt-generation'
import { canonicalIdentityForQuestion, normalizeCanonicalText } from './canonical'
import { excludesAutomaticQuestion, getUserCompletedQuestions } from './completions'
import { registerQuestionIdentity } from './identity'
import type { SharedPoolResult } from './pool'
import { builtInQuestionsFor } from './sources'
import { validateQuestionForSharedPool } from './validator'

export async function allocateBuiltInQuestion(
  service: SupabaseClient, userId: string, input: PromptGenerationInput
): Promise<SharedPoolResult | null> {
  const { taskType, selection } = input
  const excluded = await getUserCompletedQuestions(service, userId)
  const recent = new Set((input.excludePromptSummaries ?? []).map(summary => normalizeCanonicalText(summary.questionText)))
  const candidates = builtInQuestionsFor(taskType)
  if (taskType === 'task2') {
    for (let variant = 0; variant < 4; variant++) {
      const question = buildLocalGeneratedQuestion(taskType, selection, variant)
      const { fingerprint } = canonicalIdentityForQuestion(question)
      candidates.push({ ...question, id: 'built-in-t2-' + fingerprint })
    }
  }
  const start = randomInt(candidates.length)
  for (const question of [...candidates.slice(start), ...candidates.slice(0, start)]) {
    if (!validateQuestionForSharedPool(question, { selection, sourceKind: 'authorized_public' }).ok ||
      (taskType === 'task2' && selection.task2Topic !== 'random' && question.topic !== selection.task2Topic) ||
      recent.has(normalizeCanonicalText(buildPrompt(question))) || excludesAutomaticQuestion(question, excluded)) continue
    const identity = await registerQuestionIdentity(service, {
      question, sourceKind: 'authorized_public', sourceTable: 'built_in_questions', sourceId: question.id, shareable: true
    })
    const { data, error } = await service.rpc('reserve_shared_pool_question', {
      p_user_id: userId, p_canonical_question_id: identity.canonicalQuestionId
    })
    if (error) throw error
    if (data) return { ...identity, question, reused: true, aiCalls: 0 }
  }
  return null
}
