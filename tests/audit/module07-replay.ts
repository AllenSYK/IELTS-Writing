import { readFileSync } from 'node:fs'
import { getDateKeyInTimeZone } from '@/lib/date-utils'
import { currentAbility, essaysAt, type PlanSettings, type RatedEssay } from '@/lib/adaptive-learning/scoring'
import { rankCandidate, skillFocus, type Candidate, type Exposure, type Knowledge, type Review } from '@/lib/adaptive-learning/schedule'
import { optimizeWritingTarget } from '@/lib/adaptive-learning/target'
import type { SkillId } from '@/lib/skill-mastery/catalog'

type Replay = {
  settings: PlanSettings
  assessments: Array<RatedEssay & { version: number }>
  snapshots: Array<{ at: string; states: Partial<Record<SkillId, Knowledge>>; reviews: Review[] }>
  decisions: Array<{ at: string; candidates: Candidate[] }>
  observed: Array<{ candidateId: string; assignedAt: string; answeredAt: string | null; skill?: SkillId;
    correct?: boolean; independent: boolean; repeatedError?: boolean }>
}

const source = process.argv[2]
if (!source) throw new Error('Pass a path to a consented, de-identified chronological replay JSON file.')
const dataset = JSON.parse(readFileSync(source, 'utf8')) as Replay
const { settings } = dataset
let count = 0
let overlap = 0
let chosenEvidence = 0
let completed = 0
let independent = 0
let errorRecurrence = 0
let brier = 0
let comparableChanges = 0
let writingChange = 0
const coverage = new Set<string>()
const ratios = (numerator: number, denominator: number) => denominator ? numerator / denominator : null
const snapshotOrder = [...dataset.snapshots].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
const versions = [...dataset.assessments].sort((a, b) => a.version - b.version)

function assessmentHistory(asOf: Date) {
  const current = new Map<string, Replay['assessments'][number]>()
  for (const essay of essaysAt(versions, asOf)) {
    const key = essay.id + ':' + essay.task
    const previous = current.get(key)
    if (!previous || essay.version > previous.version) current.set(key, essay)
  }
  return [...current.values()]
}

for (const decision of [...dataset.decisions].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
  const now = new Date(decision.at)
  const day = getDateKeyInTimeZone(now, settings.timezone)
  const history = assessmentHistory(now)
  const profile = currentAbility(history, now, settings.timezone)
  const target = optimizeWritingTarget(profile, settings, null, 4)
  const before = snapshotOrder.find((snapshot) => Date.parse(snapshot.at) <= now.getTime())
  const covered: Exposure[] = history.map((essay) => ({
    date: getDateKeyInTimeZone(essay.at, settings.timezone), types: essay.type ? [essay.type] : [],
    keys: essay.questionId ? [essay.questionId] : [], skills: [], topics: []
  }))
  const candidates = decision.candidates.filter((item) => item.minutes <= settings.minutes).map((item) => {
    const focus = item.focus.map(({ id, task, value }) => ({ ...skillFocus(id, task, target.gaps, before?.states[id]), value }))
    const candidate = { ...item, focus }
    return { candidate, ...rankCandidate(candidate, covered, before?.reviews ?? [], day, settings.timezone) }
  }).sort((a, b) => Number(!!b.review) - Number(!!a.review) || b.score - a.score || a.candidate.id.localeCompare(b.candidate.id))
  if (!candidates.length) continue
  const chosen = candidates[0].candidate
  count++
  for (const type of chosen.types) coverage.add(type)
  if (chosen.focus.some((item) => item.contribution > 0)) chosenEvidence++

  const outcome = dataset.observed.find((item) => item.candidateId === chosen.id && item.assignedAt === decision.at)
  if (!outcome) continue
  overlap++
  if (!outcome.answeredAt || Date.parse(outcome.answeredAt) <= now.getTime()) continue
  completed++
  const focus = chosen.focus.find((item) => item.id === outcome.skill)
  if (focus && outcome.independent && typeof outcome.correct === 'boolean') {
    independent++
    brier += (focus.mastery - Number(outcome.correct)) ** 2
    if (outcome.repeatedError) errorRecurrence++
  }
  if (chosen.form !== 'essay') continue
  const next = dataset.assessments.find((essay) => essay.questionId === chosen.id && essay.at === outcome.answeredAt && essay.version === 1)
  const baseline = history.find((essay) => next && essay.task === next.task && essay.cohort && essay.cohort === next.cohort && essay.mock === next.mock)
  if (!next || !baseline) continue
  comparableChanges++
  writingChange += next.criteria.reduce((sum, score, i) => sum + (score - baseline.criteria[i]) / 4, 0)
}

console.log(JSON.stringify({
  decisions: count, matchedObservedAssignments: overlap, gapMatch: ratios(chosenEvidence, count),
  coverage: [...coverage].sort(), observedCompletion: ratios(completed, overlap), independent,
  brier: ratios(brier, independent), repeatError: ratios(errorRecurrence, independent),
  comparableWritingPairs: comparableChanges, meanObservedWritingChange: ratios(writingChange, comparableChanges)
}, null, 2))
