import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { calculateMockScore, calculateTaskScore } from '../../lib/ielts-scoring.ts'
import { currentAbility, learningAnalytics } from '../../lib/adaptive-learning/scoring.ts'
import { optimizeWritingTarget } from '../../lib/adaptive-learning/target.ts'
import { rankCandidate, scheduleLearning } from '../../lib/adaptive-learning/schedule.ts'
import { buildSkillFeatures } from '../../lib/skill-mastery/features.ts'
import { buildEssayEvidence } from '../../lib/skill-mastery/essay-evidence.ts'
import { computeQuestionFingerprint } from '../../lib/shared-question-pool/canonical.ts'

const fixtures = JSON.parse(execFileSync('python3', [fileURLToPath(new URL(
  '../../research/algorithm_reference/verification_vectors.py', import.meta.url
))], { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } }))
const errors = {}
function equals(name, actual, expected) {
  const error = Math.abs(actual - expected)
  assert.ok(error <= 1e-10, `${name}: ${actual} differs from ${expected}`)
  errors[name] = Math.max(errors[name] ?? 0, error)
}

const settings = { target: 7, examDate: null, minutes: 45, days: [1, 3, 5], timezone: 'Asia/Shanghai' }
const makeCandidate = (id, difficulty = .55) => ({
  id, keys: [id], task: 'task2', form: 'drill', title: id, minutes: 10, difficulty, source: 'drill',
  types: ['type'], topics: ['topic'], focus: [{ id: 't2_position', task: 'task2', value: .75,
    mastery: .6, contribution: .2, uncertainty: .6, coverage: 4 }]
})
for (const row of fixtures.scores) {
  const actual = calculateMockScore(calculateTaskScore(row.first).rawOverall, calculateTaskScore(row.second).rawOverall)
  equals('rawScore', actual.rawOverall, row.expected.raw)
  assert.equal(actual.displayOverall, row.expected.display)
}
for (const row of fixtures.targets) {
  const actual = optimizeWritingTarget({ criteria: row.axes, recentCounts: row.counts },
    { ...settings, target: row.goal }, row.days, 4).requested
  equals('targetCost', actual.cost, row.expected.cost)
  equals('targetWriting', actual.score, row.expected.score)
}
for (const { question, expected } of fixtures.questions) assert.equal(computeQuestionFingerprint(question, true), expected)
const vector = buildSkillFeatures(fixtures.questions[0].question)
assert.equal(Object.keys(vector).length, 31)
for (const [skill, expected] of Object.entries(fixtures.features)) assert.equal(vector[skill], expected)
const task1Vector = buildSkillFeatures(fixtures.questions[1].question)
for (const [skill, expected] of Object.entries(fixtures.task1Features)) assert.equal(task1Vector[skill], expected)
const a = fixtures.ability
const samples = a.samples.map((row, i) => ({ ...row, id: 'essay-' + i, cohort: 'scorer', mock: false }))
const actualAbility = currentAbility(samples, new Date(a.at), settings.timezone)
a.expected.forEach((value, i) => equals('ability', actualAbility.criteria[i], value))
equals('analysis', learningAnalytics(samples, new Date(a.at), settings.timezone, '14').overallDelta, a.delta)
equals('rank', rankCandidate(makeCandidate('test'), [], [{ skill: 't2_position', task: 'task2',
  due: '2026-11-28T16:00:00Z', interval: 3 }], '2026-11-30', settings.timezone).score, fixtures.rank.expected)
const { calendar } = fixtures
const schedule = {
  settings: { ...settings, examDate: calendar.exam }, from: calendar.from, through: calendar.through,
  candidates: Array.from({ length: 40 }, (_, i) => makeCandidate(String(i), .2 + (i % 8) / 10)),
  reserved: Object.entries(calendar.reserved).map(([date, minutes]) => ({ date, minutes, status: 'in_progress' })),
  reviews: [], history: []
}
const output = scheduleLearning(schedule)
for (const [date, capacity] of Object.entries(calendar.expected)) {
  assert.ok(output.filter(task => task.date === date).reduce((sum, task) => sum + task.minutes, 0) <= capacity)
}
assert.ok(output.every(task => Object.hasOwn(calendar.expected, task.date)))
assert.equal(new Set(output.map(task => task.id)).size, output.length)

if (!process.argv.includes('--benchmark-only')) {
  const observed = buildEssayEvidence({ essay: fixtures.evidence.quote, task: 'task2', questionType: 'agree_disagree',
    annotations: [], observations: ['correct', 'incorrect', 'partial'].map(result => ({ skill: 't2_position',
      quote: fixtures.evidence.quote, occurrence: 1, result, reason: 'Independent audit fixture.', certainty: 'clear' })) })
  assert.equal(observed.length, 1)
  assert.equal(observed[0].e, fixtures.evidence.expected.t2_position.observed)
}

function benchmark(run, count = 20) {
  for (let i = 0; i < 4; i++) run()
  const durations = Array.from({ length: count }, () => {
    const start = performance.now()
    run()
    return performance.now() - start
  }).sort((a, b) => a - b)
  return { count, p50Ms: durations[Math.ceil(count * .5) - 1], p95Ms: durations[Math.ceil(count * .95) - 1] }
}
const measurements = {
  task2Features: benchmark(() => buildSkillFeatures(fixtures.questions[0].question), 100),
  targetMissing: benchmark(() => optimizeWritingTarget({ criteria: Array(8).fill(null), recentCounts: [0, 0] }, settings, null, 10)),
  targetFractional: benchmark(() => optimizeWritingTarget({
    criteria: [5.12, 5.52, 6.52, 6.91, 7.03, 7.81, 8.14, 6.2], recentCounts: [3, 4]
  }, settings, 20, 10)),
  library40: benchmark(() => scheduleLearning(schedule)),
  library300: benchmark(() => scheduleLearning({ ...schedule,
    candidates: Array.from({ length: 300 }, (_, i) => makeCandidate(String(i), .2 + (i % 8) / 10)) }))
}
console.log(JSON.stringify({ seed: 20261130, weights: [1,1,1,1,2,2,2,2].map(w => w / 12),
  tolerance: 1e-10, vectorCounts: { scores: fixtures.scores.length, targets: fixtures.targets.length,
    fingerprints: fixtures.questions.length, skills: Object.keys(vector).length }, errors, measurements,
  examples: { score: fixtures.scores[0], target: fixtures.targets[0], rank: fixtures.rank, ability: actualAbility.criteria } }, null, 2))
