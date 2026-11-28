import { test } from 'node:test'
import assert from 'node:assert/strict'
import { currentAbility, essaysAt, learningAnalytics, weekStart, WritingWeights, type PlanSettings, type RatedEssay } from '../lib/adaptive-learning/scoring'
import { optimizeWritingTarget } from '../lib/adaptive-learning/target'
import { rankCandidate, scheduleLearning, skillFocus, type Candidate, type Review } from '../lib/adaptive-learning/schedule'

const now = new Date('2026-11-28T00:30:00Z')
const defaults: PlanSettings = { target: 7, examDate: null, minutes: 45, days: [1, 3, 5], timezone: 'UTC' }
const worksheet = (id: string, task: 'task1' | 'task2', at: string, scores: number[], extra: Partial<RatedEssay> = {}): RatedEssay => ({
  id, task, at, availableAt: at, criteria: scores, mock: false, cohort: 'rubric-v1:scorer-a', type: 'two_part', questionId: id, reliability: .9, ...extra
})
const bands = (value: number) => [value, value, value, value]
const raw = (values: number[]) => values.reduce((sum, value, i) => sum + value * WritingWeights[i], 0)

test('current estimates retain raw IELTS weighting and fourteen-day half-life', () => {
  const samples = [
    worksheet('earlier', 'task1', '2026-11-14T00:30:00Z', bands(4)),
    worksheet('latest', 'task1', '2026-11-28T00:00:00Z', bands(7)),
    worksheet('long', 'task2', '2026-11-28T00:00:00Z', bands(7.5))
  ]
  const ability = currentAbility(samples, now, 'UTC')
  assert.ok(Math.abs(ability.criteria[0]! - 6) < 1e-10)
  assert.equal(ability.overall?.raw, 7)
  assert.equal(currentAbility(samples.slice(0, 2), now, 'UTC').overall, null)
  const stats = learningAnalytics(samples, now, 'UTC', '14')
  assert.ok(Math.abs(stats.overallHistory! - (5.5 + 15) / 3) < 1e-10)
  assert.ok(Math.abs(stats.ability.taskBands[0]!.raw - 6) < 1e-10)
  assert.equal(stats.tasks[0].selected?.count, 1)
  assert.equal(stats.tasks[0].history?.count, 2)
  assert.equal(learningAnalytics([], now, 'UTC', '14').ability.overall, null)
})

test('target DP reaches raw 7.0 without lowering unequal or fractional estimates', () => {
  const criteria = [5.12, 5.52, 6.52, 6.91, 7.03, 7.81, 8.14, 6.2]
  const input = { recentCounts: [5, 7], criteria }
  const solved = optimizeWritingTarget(input, defaults, null, 12)
  assert.ok(raw(solved.requested.values) >= 7 - 1e-10)
  assert.ok(solved.values.every((score, i) => score >= criteria[i] && score <= 9))
  assert.ok(solved.requested.values.every((score, i) => score === criteria[i] || (score * 2) % 1 === 0))
  assert.deepEqual(solved.values, optimizeWritingTarget(input, defaults, null, 12).values)
  const roundedNotMet = optimizeWritingTarget({ criteria: Array(8).fill(6.75), recentCounts: [8, 8] }, defaults, 7, 3)
  assert.notEqual(roundedNotMet.status, 'met')
  assert.ok(raw(roundedNotMet.requested.values) >= 7 - 1e-10)
})

test('a high goal with short runway reports a baseline or conservative stage, and cold start stays unrated', () => {
  const input = { criteria: Array(8).fill(5), recentCounts: [3, 3] }
  const late = optimizeWritingTarget(input, { ...defaults, target: 9 }, 2, 1)
  assert.equal(late.status, 'baseline')
  assert.equal(late.stage, null)
  const long = optimizeWritingTarget(input, { ...defaults, target: 9 }, null, 12)
  assert.equal(long.status, 'stage')
  assert.ok(Math.abs(long.stage! - 5.5) < 1e-10)
  const met = optimizeWritingTarget(input, { ...defaults, target: 5 }, null, 3)
  assert.equal(met.status, 'met')
  assert.deepEqual(met.gaps, Array(8).fill(0))
  const cold = optimizeWritingTarget({ criteria: Array(8).fill(null), recentCounts: [0, 0] }, defaults, null, 12)
  assert.equal(cold.status, 'baseline')
  assert.ok(cold.gaps.some((gap) => gap > 0))
})

test('focus maps argument and grammar in their task context and shrinks weak evidence to the prior', () => {
  const language = { p: 0, confidence: .1, prior: .5, coverage: {} }
  const gaps = [0, 0, 0, .2, .3, 0, 0, .1]
  const grammar1 = skillFocus('lang_verb_form', 'task1', gaps, language)
  const grammar2 = skillFocus('lang_verb_form', 'task2', gaps, language)
  assert.equal(grammar1.mastery, .45)
  assert.equal(grammar1.contribution, grammar2.contribution)
  assert.ok(skillFocus('t2_argument', 'task2', gaps, undefined).contribution > grammar2.contribution)
  assert.ok(skillFocus('lang_collocation', 'task2', gaps, language).contribution < grammar2.contribution)
})

const drill = (id: string, skill: 'lang_verb_form' | 't2_argument' = 'lang_verb_form', difficulty = .6): Candidate => ({
  id, keys: [id], task: 'task2', form: 'drill', title: id, minutes: 5, difficulty, source: 'drill',
  types: ['gap'], topics: [], focus: [{ ...skillFocus(skill, 'task2', Array(8).fill(0), undefined), value: 1 }], drill: { id, skill },
  pattern: skill === 'lang_verb_form' ? 'present_perfect_past_participle' : undefined
})
const essay = (id: string, task: 'task1' | 'task2' | 'mock', minutes: number): Candidate => ({
  id, task, minutes, title: id, keys: [id], form: task === 'mock' ? 'mock' : 'essay', difficulty: .5, source: 'built_in',
  types: [], topics: [], focus: []
})
const due: Review = { pattern: 'present_perfect_past_participle', skill: 'lang_verb_form', task: 'task2',
  due: '2026-11-21T23:59:59Z', interval: 3, lapses: 2 }

test('maintenance survives zero gap; reserve time, reject repetition, and respect calendar deadlines', () => {
  const short = { settings: { ...defaults, days: [1, 3, 5], minutes: 10, examDate: '2026-12-04' }, from: '2026-11-30', through: '2026-12-13',
    candidates: [drill('repeated'), drill('fresh'), drill('argument', 't2_argument'), essay('whole', 'task2', 40)],
    reviews: [due], reserved: [{ date: '2026-11-30', minutes: 5, task: 'grammar_drill', status: 'in_progress' }],
    history: [{ date: '2026-11-29', keys: ['repeated'], types: [], topics: [], skills: [] }] }
  const result = scheduleLearning(short)
  assert.equal(result[0].id, 'fresh')
  assert.equal(result[0].reason, 'review')
  assert.ok(result.every((task) => task.minutes <= 10 && task.date < '2026-12-04' && task.id !== 'repeated'))
  assert.deepEqual(result, scheduleLearning(short))
  for (const date of ['2026-11-30', '2026-12-02']) {
    const added = result.filter((task) => task.date === date).reduce((sum, task) => sum + task.minutes, 0)
    assert.ok(added + (date === '2026-11-30' ? 5 : 0) <= 10)
  }
})

test('writing coverage and unsplittable mocks fit the week after a missed day', () => {
  const inputs = { settings: { ...defaults, minutes: 60 }, from: '2026-12-02', through: '2026-12-11',
    candidates: [essay('r1', 'task1', 20), essay('r2', 'task2', 40), essay('r3', 'task2', 40), essay('mock', 'mock', 60)],
    reviews: [], history: [], reserved: [{ date: '2026-11-30', minutes: 40, task: 'task2', status: 'rescheduled' }] }
  const result = scheduleLearning(inputs)
  assert.ok(result.some((entry) => entry.form === 'mock' && entry.minutes === 60))
  assert.ok(result.some((entry) => entry.form === 'essay'))
  assert.ok(result.every((entry) => entry.date >= '2026-12-02'))
  for (const date of new Set(result.map((task) => task.date))) {
    assert.ok(result.filter((task) => task.date === date).reduce((sum, task) => sum + task.minutes, 0) <= 60)
  }
})

test('a single 20-minute session keeps due maintenance and resumes whole writing on the next learning day', () => {
  const result = scheduleLearning({
    settings: { ...defaults, days: [1], minutes: 20, target: 5 },
    from: '2026-11-30', through: '2026-12-07',
    candidates: [essay('essay1', 'task1', 20), drill('dated'), drill('new-argument', 't2_argument')],
    reviews: [due], history: [], reserved: []
  })
  assert.ok(result.some((item) => item.reason === 'review' && item.date === '2026-11-30'))
  assert.ok(result.some((item) => item.form === 'essay' && item.date === '2026-12-07'))
})

test('difficulty fit and near-duplicate penalties rank identical objectives predictably', () => {
  const make = (id: string, difficulty: number) => {
    const item = drill(id, 't2_argument', difficulty)
    item.focus = [{ ...item.focus[0], contribution: .1 }]
    return item
  }
  const fit = make('match', .6)
  const difficult = make('hard', .95)
  assert.ok(rankCandidate(fit, [], [], '2026-11-30', 'UTC').score > rankCandidate(difficult, [], [], '2026-11-30', 'UTC').score)
  const text = 'text:do more people work from home since internet connections became widely available'
  const past = [{ date: '2026-11-28', keys: [text], skills: [], types: [], topics: [] }]
  fit.keys = ['text:do more people work from home after internet connections became widely available']
  assert.ok(rankCandidate(fit, past, [], '2026-11-30', 'UTC').score < rankCandidate(fit, [], [], '2026-11-30', 'UTC').score)
})

test('analysis uses adjacent local-date windows, exact comparability and a genuine sample threshold', () => {
  assert.equal(weekStart('2026-11-29'), '2026-11-23')
  const entries = ['2026-11-26T20:00:00Z','2026-11-25T20:00:00Z','2026-11-07T20:00:00Z','2026-11-08T20:00:00Z']
  const samples = entries.flatMap((date, i) => [
    worksheet('a' + i, 'task1', date, bands(i < 2 ? 7 : 6)),
    worksheet('b' + i, 'task2', date, bands(i < 2 ? 7.5 : 7))
  ])
  const report = learningAnalytics(samples, now, 'America/Los_Angeles', '14')
  assert.deepEqual(report.periods, { current: ['2026-11-14','2026-11-27'], previous: ['2026-10-31','2026-11-13'] })
  assert.equal(report.overallDelta, (1 + 2 * .5) / 3)
  assert.equal(report.tasks[0].selected?.count, 2)
  const copy = samples.map((item) => item.id === 'b3' ? { ...item, cohort: 'other-model' } : item)
  assert.equal(learningAnalytics(copy, now, 'America/Los_Angeles', '14').overallDelta, null)
  const timing = samples.map((item) => item.id === 'b3' ? { ...item, mock: true } : item)
  assert.equal(learningAnalytics(timing, now, 'America/Los_Angeles', '14').overallDelta, null)
})

test('as-of replay masks future submissions and later regrades; mock overall is emitted once', () => {
  const recent = '2026-11-27T12:00:00Z'
  const samples = [
    worksheet('mock', 'task1', recent, [5, 6, 6, 6], { mock: true }),
    worksheet('mock', 'task2', recent, [7, 6, 6, 6], { mock: true }),
    worksheet('partial', 'task2', recent, bands(7), { mock: true }),
    worksheet('regrade', 'task2', recent, bands(8), { availableAt: '2026-11-29T12:00:00Z' }),
    worksheet('future', 'task1', '2026-11-29T13:00:00Z', bands(9)),
  ]
  assert.equal(essaysAt(samples, now).length, 3)
  const report = learningAnalytics(samples, now, 'UTC', 'all')
  assert.deepEqual(report.mocks, [{ id: 'mock', date: '2026-11-27', raw: (5.75 + 2 * 6.25) / 3 }])
  assert.equal(report.tasks[0].history?.count, 1)
  assert.equal(report.tasks[1].history?.count, 2)
  assert.equal(report.overallDelta, null)
})
