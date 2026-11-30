import { addDaysToDateKey, getDateKeyInTimeZone } from '@/lib/date-utils'
import { roundToHalfBand } from '@/lib/ielts-scoring'

export const AdaptiveVersion = 'adaptive-writing-v3'
export const CriterionNames = ['TA', 'CC', 'LR', 'GRA', 'TR', 'CC', 'LR', 'GRA'] as const
export const WritingWeights = [1, 1, 1, 1, 2, 2, 2, 2].map((weight) => weight / 12)
export const WritingTasks = ['task1', 'task2'] as const
export type WritingTask = typeof WritingTasks[number]
export type RatedEssay = {
  id: string
  task: WritingTask
  at: string
  availableAt: string
  criteria: number[]
  cohort: string | null
  type: string | null
  questionId: string | null
  mock: boolean
  reliability: number
}
export type PlanSettings = {
  target: number
  examDate: string | null
  minutes: number
  days: number[]
  timezone: string
}
type Band = { raw: number; display: number }
const band = (raw: number): Band => ({ raw, display: roundToHalfBand(raw) })
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
const combine = (a: number | null, b: number | null) => a === null || b === null ? null : (a + 2 * b) / 3
const essayBand = (sample: RatedEssay) => mean(sample.criteria)
const Day = 86_400_000

export function validCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function calendarDistance(later: string, earlier: string) {
  return Math.round((Date.parse(later) - Date.parse(earlier)) / Day)
}

export function weekStart(day: string) {
  const weekday = new Date(day).getUTCDay()
  return addDaysToDateKey(day, -((weekday + 6) % 7))
}

export function currentAbility(essays: RatedEssay[], asOf: Date, timezone: string) {
  const today = getDateKeyInTimeZone(asOf, timezone)
  const valid = essaysAt(essays, asOf)
  const groups = WritingTasks.map((task) => valid.filter((essay) => essay.task === task))
  const criteria = groups.flatMap((group) => {
    const weights = group.map((essay) => essay.reliability * 2 ** (-calendarDistance(today, getDateKeyInTimeZone(essay.at, timezone)) / 14))
    const total = weights.reduce((sum, weight) => sum + weight, 0)
    return Array.from({ length: 4 }, (_, dimension) => total
      ? group.reduce((sum, essay, index) => sum + weights[index] * essay.criteria[dimension], 0) / total
      : null)
  })
  const taskBands = WritingTasks.map((_, index) => {
    const axes = criteria.slice(index * 4, index * 4 + 4)
    return axes.every((score): score is number => score !== null) ? band(mean(axes)) : null
  })
  const overall = combine(taskBands[0]?.raw ?? null, taskBands[1]?.raw ?? null)
  return { criteria, taskBands, overall: overall === null ? null : band(overall), counts: groups.map((group) => group.length),
    recentCounts: groups.map((group) => group.filter((essay) =>
      getDateKeyInTimeZone(essay.at, timezone) >= addDaysToDateKey(today, -27)).length) }
}

export function essaysAt<T extends RatedEssay>(essays: T[], asOf: Date) {
  const now = asOf.getTime()
  const seen = new Set<string>()
  return essays.filter((essay) => Date.parse(essay.at) <= now && Date.parse(essay.availableAt) <= now &&
    essay.criteria.length === 4 && essay.criteria.every((score) => Number.isFinite(score) && score >= 0 && score <= 9) &&
    essay.reliability > 0 && essay.reliability <= 1)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id) ||
      Date.parse(b.availableAt) - Date.parse(a.availableAt))
    .filter((essay) => {
      const key = essay.id + ':' + essay.task
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
}

function summarize(group: RatedEssay[]) {
  if (!group.length) return null
  const values = group.map(essayBand)
  return {
    count: group.length, average: band(mean(values)), latest: band(values[0]), highest: band(values.reduce((max, value) => Math.max(max, value))),
    recent5: band(mean(values.slice(0, 5))), recent10: band(mean(values.slice(0, 10))),
    criteria: Array.from({ length: 4 }, (_, i) => mean(group.map((essay) => essay.criteria[i])))
  }
}

function buckets(group: RatedEssay[], key: (essay: RatedEssay) => string | null) {
  const entries = new Map<string, RatedEssay[]>()
  for (const essay of group) {
    const label = key(essay)
    if (label) entries.set(label, [...(entries.get(label) ?? []), essay])
  }
  return [...entries].map(([label, essays]) => ({ label, count: essays.length, raw: mean(essays.map(essayBand)) }))
}

export function learningAnalytics(source: RatedEssay[], asOf: Date, timeZone: string, range: '7' | '14' | '30' | 'all', minimum = 2) {
  const essays = essaysAt(source, asOf)
  const today = getDateKeyInTimeZone(asOf, timeZone)
  const date = (essay: RatedEssay) => getDateKeyInTimeZone(essay.at, timeZone)
  const split = addDaysToDateKey(today, -13)
  const previous = addDaysToDateKey(split, -14)
  const from = range === 'all' ? '' : addDaysToDateKey(today, 1 - Number(range))
  const deltas = WritingTasks.map((task) => {
    const cohorts = new Map<string, [RatedEssay[], RatedEssay[]]>()
    for (const essay of essays) {
      if (essay.task !== task || !essay.cohort || date(essay) < previous) continue
      const key = JSON.stringify([essay.cohort, essay.mock, essay.task === 'task1' && essay.type === 'letter'])
      const group = cohorts.get(key) ?? [[], []]
      group[date(essay) >= split ? 0 : 1].push(essay)
      cohorts.set(key, group)
    }
    const pairs = [...cohorts].sort(([a, x], [b, y]) =>
      Math.min(...y.map((group) => group.length)) - Math.min(...x.map((group) => group.length)) ||
      y[0].length + y[1].length - x[0].length - x[1].length || a.localeCompare(b))
    const pair = pairs[0]?.[1]
    const counts = pair ? pair.map((group) => group.length) : [0, 0]
    return { counts, raw: pair && counts.every((count) => count >= minimum) ? mean(pair[0].map(essayBand)) - mean(pair[1].map(essayBand)) : null }
  })
  const mockGroups = new Map<string, RatedEssay[]>()
  const tasks = WritingTasks.map((task) => {
    const history = essays.filter((essay) => essay.task === task)
    const selected = history.filter((essay) => date(essay) >= from)
    return { history: summarize(history), selected: summarize(selected),
      trend: buckets(selected, date).sort((a, b) => a.label.localeCompare(b.label)),
      types: buckets(selected, (essay) => essay.type).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)) }
  })
  for (const essay of essays) {
    if (essay.mock && date(essay) >= from) mockGroups.set(essay.id, [...(mockGroups.get(essay.id) ?? []), essay])
  }
  const mocks = [...mockGroups].flatMap(([id, pair]) => {
    const first = pair.find((item) => item.task === 'task1')
    const second = pair.find((item) => item.task === 'task2')
    return first && second ? [{ id, date: date(first), raw: (essayBand(first) + 2 * essayBand(second)) / 3 }] : []
  })
  return { ability: currentAbility(essays, asOf, timeZone), deltas, mocks, tasks, minimum,
    overallDelta: combine(deltas[0].raw, deltas[1].raw),
    overallHistory: combine(tasks[0].history?.average.raw ?? null, tasks[1].history?.average.raw ?? null),
    periods: { current: [split, today], previous: [previous, addDaysToDateKey(split, -1)] } }
}
