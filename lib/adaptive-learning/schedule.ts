import { addDaysToDateKey, getDateKeyInTimeZone } from '@/lib/date-utils'
import { skillApplies, SkillsById, type SkillId } from '@/lib/skill-mastery/catalog'
import { calendarDistance, weekStart, WritingWeights, type PlanSettings, type WritingTask } from '@/lib/adaptive-learning/scoring'

export type Knowledge = { p: number; confidence: number; prior: number; coverage: { questionTypes?: number } }
export type Review = { pattern: string; skill: SkillId; task: WritingTask | null; due: string; interval: number; lapses: number }
export type Focus = { id: SkillId; task: WritingTask; contribution: number; mastery: number; uncertainty: number; coverage: number }
export type Candidate = {
  id: string
  keys: string[]
  task: WritingTask | 'mock'
  form: 'essay' | 'drill' | 'mock'
  title: string
  minutes: number
  difficulty: number
  source: 'past_paper' | 'built_in' | 'ai' | 'private' | 'drill'
  types: string[]
  topics: string[]
  focus: Array<Focus & { value: number }>
  drill?: { id: string; skill: SkillId; pattern?: string }
  pattern?: string
}
export type Scheduled = Candidate & {
  date: string
  rank: number
  reason: 'review' | 'coverage' | 'gap' | 'exploration' | 'mock'
  review?: string
}
export type Exposure = { date: string; keys: string[]; types: string[]; topics: string[]; skills: SkillId[]; completed?: boolean }
export type Reserved = { date: string; minutes: number; task: string; status: string; skills?: SkillId[]; review?: string }

const Criteria = [['TA', 'CC', 'LR', 'GRA'], ['TR', 'CC', 'LR', 'GRA']] as const
const clamp = (value: number) => Math.min(1, Math.max(0, value))

export function skillFocus(skill: SkillId, task: WritingTask, gaps: number[], evidence: Knowledge | undefined): Focus {
  const prior = evidence?.prior ?? .5
  const confidence = evidence?.confidence ?? 0
  const mastery = confidence * (evidence?.p ?? prior) + (1 - confidence) * prior
  const weights = skillApplies(skill, task) ? SkillsById.get(skill)?.weights : undefined
  const offset = task === 'task1' ? 0 : 4
  const contribution = Criteria[offset / 4].reduce((sum, criterion, index) =>
    sum + (weights?.[criterion] ?? 0) * WritingWeights[offset + index] * gaps[offset + index], 0)
  return { id: skill, task, contribution, mastery, uncertainty: 1 - confidence, coverage: evidence?.coverage.questionTypes ?? 0 }
}

function reviewFor(candidate: Candidate, reviews: Review[], day: string, timezone: string) {
  if (!candidate.drill) return undefined
  return reviews.find((review) => review.skill === candidate.drill?.skill &&
    (review.task === null || review.task === candidate.task) &&
    (!candidate.pattern || review.pattern === candidate.pattern) &&
    getDateKeyInTimeZone(review.due, timezone) <= day)
}

export function rankCandidate(candidate: Candidate, history: Exposure[], reviews: Review[], day: string, timezone: string) {
  const recent = history.filter((item) => item.date >= addDaysToDateKey(day, -28))
  const novelty = (keys: string[], field: 'topics' | 'types') => keys.length
    ? keys.reduce((sum, key) => sum + 1 / (1 + recent.filter((entry) => entry[field].includes(key)).length), 0) / keys.length : .5
  const featureTotal = candidate.focus.reduce((sum, skill) => sum + skill.value, 0) || 1
  const mastery = candidate.focus.reduce((sum, skill) => sum + skill.value * skill.mastery, 0) / featureTotal
  const uncertainty = candidate.focus.reduce((sum, skill) => sum + skill.value * (skill.uncertainty + 1 / (1 + skill.coverage)) / 2, 0) / featureTotal
  const difficulty = Math.exp(-((candidate.difficulty - clamp(mastery + .10)) ** 2) / (2 * .25 ** 2))
  const exploration = (uncertainty + novelty(candidate.types, 'types') + novelty(candidate.topics, 'topics')) / 3
  const similar = Math.max(0, ...recent.flatMap((entry) => entry.keys.flatMap((key) => candidate.keys.map((wanted) => {
    if (key === wanted) return 1
    if (!key.startsWith('text:') || !wanted.startsWith('text:')) return 0
    const left = new Set(key.slice(5).split(' '))
    const right = new Set(wanted.slice(5).split(' '))
    const intersection = [...left].filter((word) => right.has(word)).length
    const similarity = intersection / (left.size + right.size - intersection)
    return intersection >= 8 && similarity >= .8 ? similarity : 0
  })).map((score) => score * 2 ** (-Math.max(0, calendarDistance(day, entry.date)) / 7))))
  const score = difficulty * candidate.focus.reduce((sum, skill) => {
    const review = reviews.find((item) => item.skill === skill.id && (!item.task || item.task === skill.task))
    const overdue = review ? calendarDistance(day, getDateKeyInTimeZone(review.due, timezone)) : 0
    const urgency = 1 + .5 * clamp(overdue / Math.max(review?.interval ?? 1, .1))
    return sum + skill.value * skill.contribution * (1 - skill.mastery) * urgency
  }, 0) / (candidate.minutes / 10 + .1) + .02 * exploration - .03 * similar
  return { score, exploration, review: reviewFor(candidate, reviews, day, timezone) }
}

export function scheduleLearning(input: {
  settings: PlanSettings; from: string; through: string; candidates: Candidate[]; reviews: Review[];
  history: Exposure[]; reserved: Reserved[]; today?: string
}) {
  const { settings, from, through, candidates, reserved } = input
  const history = [...input.history]
  const selected: Scheduled[] = []
  const usedReviews = new Set(reserved.flatMap((task) => task.review &&
    (task.status === 'in_progress' || task.status === 'pending' && task.date >= (input.today ?? from)) ? [task.review] : []))
  const usedIds = new Set<string>()
  const dates: string[] = []
  for (let date = from; date <= through; date = addDaysToDateKey(date, 1)) {
    if (settings.examDate && date >= settings.examDate) break
    if (settings.days.includes(new Date(date).getUTCDay())) dates.push(date)
  }
  let currentWeek = ''
  let explorationMinutes = 0
  for (const date of dates) {
    const week = weekStart(date)
    const end = addDaysToDateKey(week, 6)
    if (week !== currentWeek) {
      currentWeek = week
      explorationMinutes = 0
    }
    const weeksDays = dates.filter((item) => weekStart(item) === week)
    const weeklyBudget = settings.minutes * settings.days.length
    const fixed = reserved.filter((item) => item.date === date && item.status !== 'skipped' && item.status !== 'rescheduled')
    const crowded = new Set(fixed.flatMap((item) => item.skills ?? []))
    let remaining = settings.minutes - fixed.reduce((sum, item) => sum + item.minutes, 0)
    const doneWriting = (task: WritingTask | 'mock') => selected.some((item) =>
      item.date >= week && item.date <= end && (item.task === task || item.task === 'mock') && item.form !== 'drill') ||
      reserved.some((item) => item.date >= week && item.date <= end &&
        (item.status === 'completed' || item.status === 'in_progress' || item.date >= (input.today ?? from) && item.status === 'pending') &&
        (item.task === task || item.task === 'full_test'))
    const mockAvailable = settings.minutes >= 60 && !doneWriting('mock') &&
      !reserved.some((item) => item.task === 'full_test' && ['in_progress', 'completed'].includes(item.status) &&
        item.date >= addDaysToDateKey(date, settings.examDate && calendarDistance(settings.examDate, date) <= 14 ? -6 : -13) && item.date <= date) &&
      !selected.some((item) => item.form === 'mock' && item.date >= addDaysToDateKey(date, -13))
    const reviewSince = addDaysToDateKey(date, -7)
    let reviewedRecently = selected.some((item) => item.review && item.date >= reviewSince) ||
      reserved.some((item) => item.review && item.date >= reviewSince && item.date <= date &&
        ['in_progress','completed'].includes(item.status))
    let essayAdded = fixed.some((item) => ['task1', 'task2', 'full_test'].includes(item.task))
    while (remaining >= 5) {
      const noRepeat = (candidate: Candidate) => !usedIds.has(candidate.id) && !history.some((entry) =>
        entry.date >= addDaysToDateKey(date, -13) && candidate.keys.some((key) => entry.keys.includes(key)))
      const valid = candidates.filter((candidate) => candidate.minutes <= remaining && noRepeat(candidate) &&
        (candidate.form !== 'mock' || mockAvailable && !essayAdded) &&
        (candidate.form === 'drill' ? !candidate.drill || !crowded.has(candidate.drill.skill) : !essayAdded))
      const due = input.reviews.filter((review) => !usedReviews.has(review.pattern))
      const ranked = valid.map((candidate) => ({ candidate, ...rankCandidate(candidate, history, due, date, settings.timezone) }))
        .sort((a, b) => b.score - a.score || a.candidate.id.localeCompare(b.candidate.id))
      if (!ranked.length) break
      const distinctWriting = ranked.find(({ candidate }) => candidate.form === 'essay' && candidate.task !== 'mock' && !doneWriting(candidate.task))
      const mandatoryMock = mockAvailable && (weeksDays.at(-1) === date || (settings.examDate && calendarDistance(settings.examDate, date) <= 7))
        ? ranked.find(({ candidate }) => candidate.form === 'mock') : undefined
      const mandatory = mandatoryMock ?? distinctWriting
      const review = ranked.filter((item) => item.review).sort((a, b) =>
        b.review!.lapses - a.review!.lapses || a.review!.due.localeCompare(b.review!.due) || b.score - a.score)
        .find((item) => !mandatory || item.candidate.minutes + mandatory.candidate.minutes <= remaining ||
          weeksDays.at(-1) !== date || !reviewedRecently)
      const explore = explorationMinutes < .15 * weeklyBudget
        ? ranked.filter((item) => item.exploration >= .55 &&
          explorationMinutes + item.candidate.minutes <= Math.max(10, .15 * weeklyBudget))
          .sort((a, b) => b.exploration - a.exploration || b.score - a.score)[0] : undefined
      const best = review ?? mandatory ?? explore ?? ranked.find(({ candidate }) => candidate.form !== 'mock')
      if (!best) break
      const candidate = best.candidate
      const reason = best.review ? 'review' : candidate.form === 'mock' ? 'mock' : best === mandatory ? 'coverage' : best === explore ? 'exploration' : 'gap'
      if (best.review) {
        usedReviews.add(best.review.pattern)
        reviewedRecently = true
      }
      if (reason === 'exploration') explorationMinutes += candidate.minutes
      if (candidate.form !== 'drill') essayAdded = true
      if (candidate.drill) crowded.add(candidate.drill.skill)
      remaining -= candidate.minutes
      usedIds.add(candidate.id)
      selected.push({ ...candidate, date, rank: best.score, reason, review: best.review?.pattern })
      history.push({ date, keys: candidate.keys, types: candidate.types, topics: candidate.topics,
        skills: candidate.drill ? [candidate.drill.skill] : [] })
    }
  }
  return selected
}
