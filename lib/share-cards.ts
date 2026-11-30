import { getBeijingDateKey } from '@/lib/date-utils'
import { criterionKeysForTask, scoreFromEvaluation } from '@/lib/ielts-scoring'
import type { WritingRecord } from '@/lib/writing-record-types'

export type ScoreCard = {
  kind: 'score'
  task: 'Task 1' | 'Task 2' | 'Writing'
  band: number
  date: string
  scores: { label: string; band: number }[]
}

export type TrendCard = {
  kind: 'trend'
  task: 'Task 1' | 'Task 2' | 'Writing'
  points: { date: string; band: number }[]
}

export type ShareCard = ScoreCard | TrendCard

export function scoreCardFromRecord(record: WritingRecord): ScoreCard | null {
  const band = scoreFromEvaluation(record.evaluation)
  if (band === null || band <= 0 || band > 9 || !Number.isFinite(Date.parse(record.submittedAt))) return null
  const date = getBeijingDateKey(record.submittedAt)
  if (record.taskType === 'mock') {
    const first = scoreFromEvaluation(record.components?.task1?.evaluation)
    const second = scoreFromEvaluation(record.components?.task2?.evaluation)
    if (first === null || second === null || first <= 0 || second <= 0 || first > 9 || second > 9) return null
    return { kind: 'score', task: 'Writing', band, date,
      scores: [{ label: 'Task 1', band: first }, { label: 'Task 2', band: second }] }
  }
  const labels = [record.taskType === 'task1' ? 'TA' : 'TR', 'CC', 'LR', 'GRA']
  const scores = criterionKeysForTask(record.taskType).flatMap((key, index) => {
    const value = (record.evaluation.criteria?.[key] ?? record.evaluation[key])?.score
    const score = value?.trim() ? Number(value) : NaN
    return Number.isFinite(score) && score >= 0 && score <= 9 ? [{ label: labels[index], band: score }] : []
  })
  if (scores.length !== 4) return null
  return { kind: 'score', task: record.taskType === 'task1' ? 'Task 1' : 'Task 2', band, date, scores }
}

export function trendCardFromAnalysis(
  task: TrendCard['task'], entries: readonly { date: string; band: number }[]
): TrendCard | null {
  const points = entries.filter(({ date, band }) => /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(Date.parse(date)) && Number.isFinite(band) && band > 0 && band <= 9)
    .sort((a, b) => a.date.localeCompare(b.date)).slice(-30)
  if (points.length < 2 || points[0].date === points[points.length - 1].date) return null
  return { kind: 'trend', task, points }
}
