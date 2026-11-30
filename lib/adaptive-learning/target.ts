import { WritingWeights, type PlanSettings } from '@/lib/adaptive-learning/scoring'

type Ability = { criteria: (number | null)[]; recentCounts: number[] }
type Option = { value: number; cost: number }
type State = { values: number[]; cost: number; score: number }
const ScalarWeights = [1, 1, 1, 1, 2, 2, 2, 2]
const MissingPrior = 5.5
const Tolerance = 1e-10

function solve(base: number[], limits: number[], target: number, risk: number[]): State {
  const baselineScore = base.reduce((sum, value, i) => sum + value * WritingWeights[i], 0)
  if (baselineScore + Tolerance >= target) return { values: base, cost: 0, score: baselineScore }
  let states = new Map<number, State>([[0, { values: [], cost: 0, score: 0 }]])
  for (const [i, current] of base.entries()) {
    const options: Option[] = [{ value: current, cost: 0 }]
    for (let step = Math.floor(current * 2 + Tolerance) + 1; step <= limits[i] * 2 + Tolerance; step++) {
      const value = step / 2
      const gap = value - current
      options.push({ value, cost: gap * (1 + risk[i] + Math.max(0, value - 7) * .18) + .36 * gap ** 2 })
    }
    const halfSteps = current * 2
    const isOnLattice = Number.isInteger(halfSteps)
    const next = new Map<number, State>()
    for (const [key, state] of states) {
      for (const option of options) {
        // Half-band baselines share the integer score lattice. Only unchanged fractional
        // baselines need a mask to preserve their offsets when paths are merged.
        const changed = option.value !== current
        const nextKey = isOnLattice || changed
          ? key + option.value * 2 * ScalarWeights[i]
          : key + (2 ** i) * 256
        const cost = state.cost + option.cost
        const prior = next.get(nextKey)
        if (!prior || cost < prior.cost - Tolerance) {
          next.set(nextKey, { values: [...state.values, option.value], cost, score: state.score + WritingWeights[i] * option.value })
        }
      }
    }
    states = next
  }
  let best: State | undefined
  let highest: State | undefined
  for (const state of states.values()) {
    if (!highest || state.score > highest.score + Tolerance ||
      (Math.abs(state.score - highest.score) <= Tolerance && state.cost < highest.cost)) highest = state
    if (state.score + Tolerance < target) continue
    if (!best || state.cost < best.cost - Tolerance ||
      (Math.abs(state.cost - best.cost) <= Tolerance && state.score < best.score - Tolerance)) best = state
  }
  return (best ?? highest)!
}

export function optimizeWritingTarget(ability: Ability, settings: PlanSettings, availableDays: number | null, remainingSessions: number) {
  const started = performance.now()
  const baseline = ability.criteria.map((score) => score ?? MissingPrior)
  const current = baseline.reduce((sum, score, index) => sum + score * WritingWeights[index], 0)
  const measured = ability.criteria.every((score) => score !== null)
  const risk = baseline.map((_, i) => .45 / (1 + ability.recentCounts[i < 4 ? 0 : 1]) + (availableDays !== null && availableDays < 14 ? .35 : 0))
  const requested = solve(baseline, baseline.map(() => 9), settings.target, risk)
  const evidence = measured && ability.recentCounts.every((count) => count >= 2)
  const practiceOpportunity = remainingSessions >= 4 && settings.minutes >= 20
  const limits = baseline.map((score, i) => evidence && practiceOpportunity && ability.recentCounts[i < 4 ? 0 : 1] >= 2
    ? Math.min(9, Math.floor((score + .5) * 2 + Tolerance) / 2) : score)
  const attainable = solve(baseline, limits, settings.target, risk)
  const alreadyMet = measured && current + Tolerance >= settings.target
  const supported = alreadyMet || evidence && practiceOpportunity && attainable.score + Tolerance >= settings.target
  // Keep using the requested goal to prioritize missing evidence while stating the stage separately.
  const staged = !supported && evidence && practiceOpportunity && attainable.score > current + Tolerance
  const selected = staged ? attainable : requested
  return { baseline, values: selected.values, gaps: selected.values.map((value, i) => Math.max(0, value - baseline[i]) / 9),
    requested, score: selected.score, cost: selected.cost, goal: settings.target,
    status: alreadyMet ? 'met' as const : supported ? 'working' as const : staged ? 'stage' as const : 'baseline' as const,
    stage: staged ? attainable.score : null, elapsedMs: performance.now() - started }
}
