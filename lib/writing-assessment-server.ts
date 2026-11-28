import 'server-only'
import { after } from 'next/server'
import { createHash } from 'node:crypto'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { normalizeEvaluation } from '@/lib/writing-records'
import { buildEssayEvidence } from '@/lib/skill-mastery/essay-evidence'
import type { EssayEvaluationInput, SkillEvaluation } from '@/lib/ielts-evaluation'

let cleanupAt = 0

function hashSource(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

export async function issueWritingAssessment(userId: string, input: EssayEvaluationInput, evaluation: SkillEvaluation) {
  const { skillObservations, ...report } = evaluation
  const normalized = normalizeEvaluation(report)
  const scoring = normalized?.scoring
  if (!scoring) throw new Error('Missing assessment scoring metadata')

  const service = createSupabaseServiceRoleClient()
  if (Date.now() - cleanupAt > 3_600_000) {
    cleanupAt = Date.now()
    after(async () => {
      const { error } = await service.from('writing_assessments').delete()
        .is('essay_id', null).lt('occurred_at', new Date(Date.now() - 86_400_000).toISOString())
      if (error) cleanupAt = 0
    })
  }
  const { data, error } = await service.from('writing_assessments').insert({
    user_id: userId,
    task_type: input.taskType,
    essay_hash: hashSource(input.essay),
    prompt_hash: hashSource(input.prompt ?? ''),
    evaluation: normalized,
    skill_question_type: input.questionType || null,
    skill_observations: buildEssayEvidence({
      essay: input.essay, task: input.taskType, questionType: input.questionType,
      annotations: normalized.annotations ?? [], observations: skillObservations ?? []
    })
  }).select('id').single()
  if (error || !data) throw new Error('Writing assessment could not be registered')

  return { ...report, scoring: { ...scoring, assessmentId: data.id as string } }
}
