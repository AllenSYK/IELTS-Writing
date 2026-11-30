import type { SupabaseClient } from '@supabase/supabase-js'
import { buildSkillFeatures } from '@/lib/skill-mastery/features'
import type { WritingQuestion } from '@/lib/ielts-questions'
import { canonicalIdentityForQuestion, computeQuestionFingerprint, type QuestionSourceKind } from './canonical'

export async function registerQuestionIdentity(service: SupabaseClient, input: {
  question: WritingQuestion
  sourceKind: QuestionSourceKind
  sourceTable: string
  sourceId: string | null
  userId?: string
  shareable?: boolean
  subtype?: string | null
  topic?: string | null
  modelId?: string | null
  modelVersion?: string | null
}) {
  const { question, sourceKind, sourceTable, sourceId, userId, shareable = false } = input
  const identity = canonicalIdentityForQuestion(question)
  const prompt = [question.promptLead, question.promptDetail].filter(Boolean).join('\n').trim()
  const features = buildSkillFeatures(question)
  const result = question.taskType === 'task1'
    ? await service.rpc('register_task1_question_identity', {
      p_fingerprint: identity.fingerprint, p_legacy_fingerprint: computeQuestionFingerprint(question, true),
      p_source_kind: sourceKind, p_source_table: sourceTable, p_source_id: sourceId,
      p_question: question, p_prompt: prompt, p_features: features, p_shareable: shareable,
      p_subtype: input.subtype ?? null, p_model_id: input.modelId ?? null, p_model_version: input.modelVersion ?? null,
      p_user_id: userId ?? null
    })
    : await service.rpc('register_task2_question_identity', {
      p_fingerprint: identity.fingerprint, p_question: question, p_prompt: prompt,
      p_source_kind: sourceKind, p_source_table: sourceTable, p_source_id: sourceId,
      p_features: features, p_shareable: shareable, p_topic: input.topic ?? null,
      p_model_id: input.modelId ?? null, p_model_version: input.modelVersion ?? null, p_user_id: userId ?? null
    })
  if (result.error) throw result.error
  const row = Array.isArray(result.data) ? result.data[0] : result.data
  if (!row?.canonical_question_id || !row.short_code) throw new Error('Missing registered question identity')
  return { canonicalQuestionId: String(row.canonical_question_id), shortCode: String(row.short_code) }
}
