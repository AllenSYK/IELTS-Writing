import { readSheet } from 'read-excel-file/node'
import { z } from 'zod'
import { pastPaperPracticeReadiness } from '@/lib/past-paper-readiness'
import { Task2EssayTypes, Task2Topics } from '@/lib/writing-options'
import { questionFeatures, type QuestionFeatures } from './fingerprints'
import { validateImportedVisuals } from './visuals'
import { Day, WebSource } from './source-metadata'

export const MaxImportBytes = 2 * 1024 * 1024
export const MaxImportRows = 500
const SourceTypes = ['official', 'official_public', 'published_collection', 'published_book', 'recalled', 'exam_recall', 'curated',
  'platform_curated', 'user_submitted', 'other'] as const
const CanonicalQuestion = z.object({
  taskType: z.enum(['task1_academic', 'task1_general', 'task2']),
  title: z.string().min(1).max(300),
  questionText: z.string().min(20).max(16_000),
  summary: z.string().max(1_000).default(''),
  task1VisualTypes: z.array(z.enum(['line', 'bar', 'pie', 'table', 'mixed', 'process', 'map', 'letter'])).max(7).default([]),
  task1VisualData: z.record(z.string(), z.unknown()).nullable().default(null),
  task2QuestionType: z.enum(Task2EssayTypes).optional(),
  topics: z.array(z.enum(Task2Topics)).max(16).default([]),
  subQuestions: z.array(z.string().min(1).max(1_000)).max(20).default([]),
  sourceType: z.enum(SourceTypes).default('other'),
  sourceName: z.string().max(300).optional(),
  sourceUrl: WebSource.optional(),
  sourceDate: Day.optional(),
  examDate: Day.optional(),
  examYear: z.number().int().min(1980).max(2200).optional(),
  examSession: z.enum(['morning', 'afternoon', 'evening', 'unknown']).default('unknown'),
  examMode: z.enum(['paper', 'computer', 'unknown']).default('unknown'),
  examCountry: z.string().max(100).optional(),
  examRegion: z.string().max(100).optional(),
  examCity: z.string().max(100).optional(),
  rights: z.enum(['license', 'original', 'public_domain', 'unknown']).default('unknown'),
  rightsEvidence: z.string().max(2_000).optional(),
  reliability: z.enum(['confirmed', 'multiple_reports', 'single_report', 'uncertain']).default('uncertain'),
  completeness: z.enum(['complete', 'mostly_complete', 'partial', 'summary_only', 'missing']).default('complete')
})
export type CanonicalQuestion = z.infer<typeof CanonicalQuestion>

type ParsedRecord = { row: number; raw: unknown }
type Validation = { question: CanonicalQuestion | null; issues: string[] }
export type ImportFormat = 'json' | 'csv' | 'xlsx'
type Adapter = {
  parse: (source: Buffer) => Promise<ParsedRecord[]>
  normalize: (record: unknown) => unknown
  validate: (record: unknown) => Validation
  deduplicate: (record: CanonicalQuestion) => QuestionFeatures
  mapToCanonicalQuestion: (record: CanonicalQuestion) => CanonicalQuestion
}

function parseCsv(text: string) {
  const rows: string[][] = []
  let row: string[] = []
  let value = ''
  let quoted = false
  let afterQuote = false

  for (let index = 0; index <= text.length; index++) {
    const char = text[index] ?? '\n'
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { value += '"'; index++; continue }
      if (char === '"') { quoted = false; afterQuote = true; continue }
      if (index === text.length) throw new Error('CSV 存在未结束的引号。')
      value += char
      continue
    }
    if (char === ',' || char === '\n' || char === '\r') {
      row.push(value)
      value = ''
      afterQuote = false
      if (char !== ',') {
        if (index < text.length || row.some(Boolean)) rows.push(row)
        row = []
        if (char === '\r' && text[index + 1] === '\n') index++
      }
      continue
    }
    if (afterQuote || (char === '"' && value)) throw new Error('请核对 CSV 的字段引号。')
    if (char === '"') quoted = true
    else value += char
  }
  return rows
}

function tableRecords(rows: unknown[][]) {
  const [first, ...data] = rows
  const columns = first?.map((value) => typeof value === 'string' ? value.trim().replace(/^\uFEFF/, '') : '') ?? []
  if (!columns.includes('questionText') || columns.some((value) => !value) || new Set(columns).size !== columns.length) {
    throw new Error('表头必须包含 questionText，且每个列名唯一。')
  }
  return data.flatMap((cells, index) => cells.some((cell) => cell !== '' && cell != null)
    ? [{ row: index + 2, raw: cells.length > columns.length
      ? { invalidColumnCount: true }
      : Object.fromEntries(columns.map((column, cell) => [column, cells[cell]])) }] : [])
}

function decode(source: Buffer) {
  return new TextDecoder('utf-8', { fatal: true }).decode(source)
}

function normalize(input: unknown): unknown {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input
  const data = Object.fromEntries(Object.entries(input)
    .filter(([, value]) => value !== '' && value != null)
    .map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value]))
  if (data.taskType === 'task1' || data.taskType === 'task1_academic') data.taskType = 'task1_academic'
  if (data.taskType === 'task1_general_letter') data.taskType = 'task1_general'
  for (const key of ['sourceDate', 'examDate']) if (data[key] instanceof Date) data[key] = data[key].toISOString().slice(0, 10)
  if (typeof data.examYear === 'string' && /^\d{4}$/.test(data.examYear)) data.examYear = Number(data.examYear)
  for (const key of ['task1VisualTypes', 'topics', 'subQuestions', 'task1VisualData']) {
    if (typeof data[key] === 'string') {
      try { data[key] = JSON.parse(data[key]) } catch { /* Validation reports the invalid field. */ }
    }
  }
  return data
}

function validate(input: unknown): Validation {
  const parsed = CanonicalQuestion.safeParse(input)
  if (!parsed.success) return { question: null, issues: parsed.error.issues.map((issue) => `${issue.path.join('.')} · ${issue.message}`) }
  const question = parsed.data
  const issues: string[] = []
  if (!question.sourceUrl) issues.push('缺少可核查的来源链接。')
  if (question.rights === 'unknown' || !question.rightsEvidence) issues.push('需要收录许可及书面依据。')
  if (question.completeness !== 'complete') issues.push('题目完整度待核查。')
  if (question.examDate && question.examYear && Number(question.examDate.slice(0, 4)) !== question.examYear) issues.push('考试年份和考试日期不一致。')
  if (question.taskType === 'task1_academic') {
    issues.push(...validateImportedVisuals(question.task1VisualData, question.task1VisualTypes))
  } else {
    const readiness = pastPaperPracticeReadiness(question)
    if (!readiness.ready) issues.push(readiness.message)
  }
  if (question.taskType === 'task2') {
    if (!question.task2QuestionType || question.task2QuestionType === 'random') issues.push('缺少 Task 2 作答类型。')
    if (!question.topics.length || question.topics.includes('random')) issues.push('缺少 Task 2 主题。')
    const rawText = question.questionText.normalize('NFKC').replace(/\s+/g, ' ').toLowerCase()
    const subQuestions = question.subQuestions.map((part) => part.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase())
    if (subQuestions.some((part) => !rawText.includes(part)) || new Set(subQuestions).size !== subQuestions.length) {
      issues.push('子问题须逐项对应原始题干。')
    }
    if (question.task2QuestionType === 'two_part' && subQuestions.length < 2) issues.push('双问题题型需要两条独立的原始子问题。')
  }
  return { question, issues }
}

function mapToCanonicalQuestion(record: CanonicalQuestion): CanonicalQuestion {
  return {
    ...record,
    examYear: record.examDate ? Number(record.examDate.slice(0, 4)) : record.examYear,
    task1VisualTypes: record.taskType === 'task1_general' ? ['letter'] : record.task1VisualTypes,
    reliability: ['recalled', 'exam_recall', 'user_submitted'].includes(record.sourceType) && record.reliability === 'confirmed'
      ? 'multiple_reports' : record.reliability
  }
}

const adapters = new Map<string, Adapter>()
const defaults = { normalize, validate, deduplicate: questionFeatures, mapToCanonicalQuestion }

export function registerQuestionAdapter(id: string, adapter: Adapter) {
  if (!id || adapters.has(id)) throw new Error('题库适配器标识已存在。')
  adapters.set(id, adapter)
}

registerQuestionAdapter('json', { ...defaults, async parse(source) {
  const data: unknown = JSON.parse(decode(source))
  if (!Array.isArray(data)) throw new Error('JSON 文件须包含题目对象数组。')
  return data.map((raw, index) => ({ row: index + 1, raw }))
} })
registerQuestionAdapter('csv', { ...defaults, async parse(source) { return tableRecords(parseCsv(decode(source))) } })
registerQuestionAdapter('xlsx', { ...defaults, async parse(source) { return tableRecords(await readSheet(source)) } })

export async function parseQuestionImport(adapterId: string, source: Buffer) {
  const adapter = adapters.get(adapterId)
  if (!adapter) throw new Error('无法识别文件格式。请使用 JSON、CSV 或 XLSX。')
  if (!source.length || source.length > MaxImportBytes) throw new Error('请选择不超过 2 MB 的文件。')
  const items = await adapter.parse(source)
  const expanded = JSON.stringify(items)
  if (Buffer.byteLength(expanded) > MaxImportBytes || expanded.includes('\\u0000')) {
    throw new Error('展开后的资料过大或包含无效字符。')
  }
  if (!items.length || items.length > MaxImportRows) throw new Error('每个批次须包含 1 至 500 条题目。')
  return items.map(({ row, raw }) => {
    const result = adapter.validate(adapter.normalize(raw))
    const question = result.question && adapter.mapToCanonicalQuestion(result.question)
    return { row, raw, question, issues: result.issues, features: question && adapter.deduplicate(question) }
  })
}

export type ImportLine = Awaited<ReturnType<typeof parseQuestionImport>>[number]
