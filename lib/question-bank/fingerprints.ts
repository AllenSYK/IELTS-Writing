import { createHash } from 'node:crypto'
import { readCanonicalVisualSource } from './visuals'

export function normalizedQuestionText(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim()
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, child]) => [key, stable(child)]))
}

export function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(stable(value))).digest('hex')
}

type FeatureSource = {
  taskType: string
  questionText: string
  task1VisualTypes?: string[] | null
  task1VisualData?: Record<string, unknown> | null
  task2QuestionType?: string | null
  topics?: string[] | null
}

export function questionFeatures(source: FeatureSource) {
  const text = normalizedQuestionText(source.questionText)
  const years = [...new Set(text.match(/\b(?:18|19|20|21)\d{2}\b/g) ?? [])].sort()
  const tokens = [...new Set(text.match(/[\p{L}\p{N}]+/gu) ?? [])].sort().slice(0, 512)
  const questions = (text.match(/\?/g) ?? []).length
  const sourceVisual = source.task1VisualData
  const parsed = readCanonicalVisualSource(sourceVisual)
  const { chart, map, process, growthRates, pieUnits } = parsed.success ? parsed.data : {}
  type ChartLike = NonNullable<typeof chart> | NonNullable<NonNullable<typeof chart>['charts']>[number]
  function chartStructure(value: ChartLike): unknown {
    return ['kind' in value ? value.kind : value.chartType, value.xAxis?.categories, value.tableData?.columns,
      value.pieData?.map((item) => item.label), value.series?.map((item) => item.name),
      'charts' in value ? value.charts?.map(chartStructure) : undefined]
  }
  const structure = {
    version: 1, taskType: source.taskType, visualTypes: source.task1VisualTypes ?? [], years,
    essayType: source.task2QuestionType ?? null, topics: [...(source.topics ?? [])].sort(),
    questions,
    chart: chart ? chartStructure(chart) : null,
    map: map?.panels?.map((panel) => [panel.title, panel.features.map((feature) => feature.type)]) ?? null,
    process: process ? [process.isCyclic, process.steps?.map((step) => step.title)] : null
  }
  const textHash = digest([source.taskType, text])
  return {
    textHash,
    exactHash: digest([textHash, source.taskType === 'task1_academic' ? (parsed.success ? { chart, map, process, growthRates, pieUnits } : sourceVisual ?? null) : null]),
    structureHash: digest(structure),
    vector: { ...structure, tokens, wordCount: (text.match(/\S+/g) ?? []).length }
  }
}

export type QuestionFeatures = ReturnType<typeof questionFeatures>

export function duplicateLevel(incoming: QuestionFeatures, existing: QuestionFeatures, similarity: boolean) {
  if (incoming.vector.taskType !== existing.vector.taskType) return null
  if (incoming.exactHash === existing.exactHash) return 'exact'
  if (incoming.textHash === existing.textHash || incoming.structureHash === existing.structureHash) return 'structure'
  if (!similarity) return null
  const tokens = new Set(existing.vector.tokens)
  const shared = incoming.vector.tokens.filter((token) => tokens.has(token)).length
  const union = incoming.vector.tokens.length + tokens.size - shared
  return shared >= 8 && shared / union >= 0.8 ? 'similar' : null
}
