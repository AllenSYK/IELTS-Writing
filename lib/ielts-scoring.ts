import {
  CriterionKeys,
  Task1CriterionKeys,
  Task2CriterionKeys,
  type CriterionKey,
  type EssayEvaluation,
  type WritingRecord,
  type WritingTaskType
} from '@/lib/writing-record-types'

export function parseBand(score: string | number | null | undefined) {
  if (typeof score === 'number') {
    return Number.isFinite(score) ? score : null
  }
  if (!score) return null
  const match = String(score).match(/\d+(?:\.\d+)?/)
  return match ? Number(match[0]) : null
}

export function roundToHalfBand(value: number) {
  if (!Number.isFinite(value)) return 0

  return Math.min(9, Math.max(0, Math.floor(2 * value + 0.5) / 2))
}

export const ScoringAlgorithmVersion = 'ielts-writing-raw-v1'

function criterionBand(value: string | number | null | undefined) {
  if (value == null || (typeof value === 'string' && !/^\d+(?:\.\d+)?$/.test(value.trim()))) return null
  const score = Number(value)
  return Number.isFinite(score) && score >= 0 && score <= 9 ? score : null
}

export function calculateTaskScore(scores: Array<string | number | null | undefined>) {
  const parsed = scores.map(criterionBand)
  if (parsed.length !== 4 || parsed.some((score) => score === null)) return null
  const rawCriteria = parsed as [number, number, number, number]
  const rawOverall = rawCriteria.reduce((sum, score) => sum + score, 0) / 4
  return { rawCriteria, rawOverall, displayOverall: roundToHalfBand(rawOverall) }
}

export function calculateEssayOverallBand(scores: Array<string | number | null | undefined>) {
  return calculateTaskScore(scores)?.displayOverall ?? null
}

export function rawTaskOverall(evaluation: EssayEvaluation, task: 'task1' | 'task2') {
  if (!evaluation.overallBand && !evaluation.bandEstimate) return null
  const scores = criterionKeysForTask(task).map((key) => (evaluation.criteria?.[key] ?? evaluation[key])?.score)
  const score = calculateTaskScore(scores)
  // Old reports without criterion breakdowns only contain the displayed band.
  if (!score && !evaluation.scoring && (evaluation.annotationVersion ?? 1) < 2) {
    return criterionBand(evaluation.overallBand || evaluation.bandEstimate)
  }
  return score?.rawOverall ?? null
}

export function calculateMockScore(task1: number | null, task2: number | null) {
  if (task1 === null || task2 === null || !Number.isFinite(task1) || !Number.isFinite(task2) ||
    task1 < 0 || task1 > 9 || task2 < 0 || task2 > 9) return null
  const rawOverall = (task1 + 2 * task2) / 3
  return { rawOverall, displayOverall: roundToHalfBand(rawOverall) }
}

export function formatBandNumber(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  const rounded = roundToHalfBand(value)
  return rounded.toFixed(rounded % 1 === 0 ? 0 : 1)
}

export function scoreFromEvaluation(evaluation: Pick<EssayEvaluation, 'overallBand' | 'bandEstimate'> | undefined) {
  return parseBand(evaluation?.overallBand ?? evaluation?.bandEstimate)
}

export function calculateWritingOverall(task1Band: number, task2Band: number) {
  return roundToHalfBand((task1Band + task2Band * 2) / 3)
}

export function averageBands(values: Array<number | null | undefined>) {
  const scores = values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
  if (scores.length === 0) return null
  return scores.reduce((sum, score) => sum + score, 0) / scores.length
}

export function weightedCriterionScore(task1Score: string | undefined, task2Score: string | undefined) {
  const first = parseBand(task1Score)
  const second = parseBand(task2Score)
  if (first === null && second === null) return undefined
  if (first === null) return formatBandNumber(second)
  if (second === null) return formatBandNumber(first)
  return formatBandNumber(calculateWritingOverall(first, second))
}

export function criterionKeysForTask(taskType: WritingTaskType): CriterionKey[] {
  if (taskType === 'task1') return [...Task1CriterionKeys]
  if (taskType === 'task2') return [...Task2CriterionKeys]
  return [...CriterionKeys]
}

export function collectTaskScores(records: WritingRecord[], taskType: Exclude<WritingTaskType, 'mock'>) {
  return records.flatMap((record) => {
    if (record.taskType === taskType) {
      const score = scoreFromEvaluation(record.evaluation)
      return score === null ? [] : [score]
    }
    const component = record.components?.[taskType]
    const score = scoreFromEvaluation(component?.evaluation)
    return score === null ? [] : [score]
  })
}

export function averageTaskBand(records: WritingRecord[], taskType: Exclude<WritingTaskType, 'mock'>) {
  return averageBands(collectTaskScores(records, taskType))
}

export function isExpiredAt(expiresAt: string | null | undefined, now = Date.now()) {
  if (!expiresAt) return false
  const time = new Date(expiresAt).getTime()
  return Number.isFinite(time) && time <= now
}
