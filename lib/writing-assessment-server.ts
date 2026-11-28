import 'server-only'
import { after } from 'next/server'
import { createHash } from 'node:crypto'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { normalizeEvaluation } from '@/lib/writing-records'
import type { EssayEvaluation } from '@/lib/writing-record-types'
import type { EssayEvaluationInput } from '@/lib/ielts-evaluation'

let cleanupAt = 0

function hashSource(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

export async function issueWritingAssessment(userId: string, input: EssayEvaluationInput, evaluation: EssayEvaluation) {
  const normalized = normalizeEvaluation(evaluation)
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
    evaluation: normalized
  }).select('id').single()
  if (error || !data) throw new Error('Writing assessment could not be registered')

  return { ...evaluation, scoring: { ...scoring, assessmentId: data.id as string } }
}
