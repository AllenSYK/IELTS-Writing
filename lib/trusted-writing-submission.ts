import { isDeepStrictEqual } from 'node:util'
import { calculateMockScore, rawTaskOverall } from '@/lib/ielts-scoring'
import type { EssayEvaluation, WritingRecord } from '@/lib/writing-record-types'

function scoreFields(evaluation: EssayEvaluation | undefined) {
  if (!evaluation) return null
  const { overallBand, bandEstimate, criteria, scoring, model, taskAchievement, taskResponse,
    coherenceCohesion, lexicalResource, grammaticalRangeAccuracy } = evaluation
  if (!overallBand && !bandEstimate && !(criteria && Object.keys(criteria).length) && !scoring && !taskAchievement && !taskResponse &&
    !coherenceCohesion && !lexicalResource && !grammaticalRangeAccuracy) return null
  return { overallBand, bandEstimate, criteria, scoring, model, taskAchievement, taskResponse,
    coherenceCohesion, lexicalResource, grammaticalRangeAccuracy }
}

// The database attaches a receipt only after checking its owner, original essay, prompt and report fields.
// A historical unsigned report may be saved again with the same source and score fields.
export function canSaveWritingSubmission(next: WritingRecord, previous: WritingRecord | null) {
  if (previous && previous.taskType !== next.taskType) return false
  if (next.taskType !== 'mock') {
    if (next.evaluation.scoring?.assessmentId) return true
    const score = scoreFields(next.evaluation)
    if (!score) return !scoreFields(previous?.evaluation)
    return previous !== null && next.prompt === previous.prompt && next.originalEssay === previous.originalEssay &&
      isDeepStrictEqual(score, scoreFields(previous.evaluation))
  }

  for (const task of ['task1', 'task2'] as const) {
    const component = next.components?.[task]
    if (component?.evaluation?.scoring?.assessmentId) continue
    const oldComponent = previous?.components?.[task]
    const score = scoreFields(component?.evaluation)
    if (!score && !scoreFields(oldComponent?.evaluation)) continue
    if (!component || !oldComponent || component.essay !== oldComponent.essay ||
      component.prompt !== oldComponent.prompt || !isDeepStrictEqual(score, scoreFields(oldComponent.evaluation))) return false
  }

  const display = next.evaluation.overallBand || next.evaluation.bandEstimate
  const first = next.components?.task1?.evaluation
  const second = next.components?.task2?.evaluation
  const firstSigned = first?.scoring?.assessmentId
  const secondSigned = second?.scoring?.assessmentId
  if (!firstSigned && !secondSigned) {
    const score = scoreFields(next.evaluation)
    return score === null || isDeepStrictEqual(score, scoreFields(previous?.evaluation))
  }

  const expected = calculateMockScore(first ? rawTaskOverall(first, 'task1') : null,
    second ? rawTaskOverall(second, 'task2') : null)
  return expected ? display !== '' && Number(display) === expected.displayOverall : !display
}
