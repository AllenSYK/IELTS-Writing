import { createHash } from 'node:crypto'
import type { WritingQuestion } from '@/lib/ielts-questions'

export const CANONICALIZATION_VERSION = 'canonical-v1'

export type QuestionSourceKind = 'real_exam' | 'ai_generated' | 'authorized_public' | 'private_upload'

export type CanonicalQuestionInput = {
  taskType: 'task1' | 'task2'
  questionType?: string | null
  trainingType?: string | null
  promptLead?: string | null
  promptDetail?: string | null
  promptText?: string | null
  chartSpec?: unknown
  mapSpec?: unknown
  processSpec?: unknown
  structuredData?: unknown
}

export function normalizeCanonicalText(value: string | null | undefined): string {
  if (!value) return ''
  return value
    .normalize('NFKC')
    .replace(/\r\n?/g, '\n')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
}

/**
 * Deterministic canonicalizer that sorts object keys recursively while preserving
 * all semantic numbers, units, dates, coordinates, map/process structures, and text.
 */
export function canonicalizeValue(value: unknown): unknown {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return normalizeCanonicalText(value)
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    return Object.is(value, -0) ? 0 : value
  }
  if (typeof value === 'boolean') return value
  if (Array.isArray(value)) return value.map((item) => canonicalizeValue(item))
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entryValue]) => entryValue !== undefined)
      .sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey))
    const normalized: Record<string, unknown> = {}
    for (const [key, entryValue] of entries) {
      normalized[key] = canonicalizeValue(entryValue)
    }
    return normalized
  }
  return String(value)
}

function normalizedPromptParts(input: CanonicalQuestionInput): { lead: string; detail: string; combined: string } {
  const lead = normalizeCanonicalText(input.promptLead)
  const detail = normalizeCanonicalText(input.promptDetail)
  if (lead || detail) {
    const combined = [lead, detail].filter(Boolean).join('\n')
    return { lead, detail, combined }
  }
  const combined = normalizeCanonicalText(input.promptText)
  return { lead: combined, detail: '', combined }
}

function normalizeQuestionTypeForFingerprint(taskType: 'task1' | 'task2', rawType: string | null | undefined): string {
  const normalized = normalizeCanonicalText(rawType)
  if (!normalized) return taskType === 'task1' ? 'task1_unspecified' : 'task2_unspecified'
  if (normalized === 'line_graph') return 'line_chart'
  if (normalized === 'bar_graph') return 'bar_chart'
  if (normalized === 'process_diagram') return 'process'
  return normalized
}

export function buildCanonicalPayload(input: CanonicalQuestionInput): Record<string, unknown> {
  const prompt = normalizedPromptParts(input)
  const questionType = normalizeQuestionTypeForFingerprint(input.taskType, input.questionType)

  if (input.taskType === 'task1') {
    return {
      version: CANONICALIZATION_VERSION,
      taskType: 'task1',
      trainingType: normalizeCanonicalText(input.trainingType) || (questionType === 'letter' ? 'general_training' : 'academic'),
      questionType,
      prompt: prompt.combined,
      chartSpec: canonicalizeValue(input.chartSpec ?? null),
      mapSpec: canonicalizeValue(input.mapSpec ?? null),
      processSpec: canonicalizeValue(input.processSpec ?? null)
    }
  }

  return {
    version: CANONICALIZATION_VERSION,
    taskType: 'task2',
    questionType,
    prompt: prompt.combined
  }
}

export function computeQuestionFingerprint(input: CanonicalQuestionInput): string {
  const payload = buildCanonicalPayload(input)
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex')
}

export function buildCanonicalQuestionId(taskType: 'task1' | 'task2', fingerprint: string): string {
  return `${taskType === 'task1' ? 'Q-T1-' : 'Q-T2-'}${fingerprint}`
}

export function buildShortQuestionCode(taskType: 'task1' | 'task2', fingerprint: string): string {
  return `${taskType === 'task1' ? 'T1-' : 'T2-'}${fingerprint.slice(0, 8).toUpperCase()}`
}

export function canonicalIdentityForQuestion(question: WritingQuestion) {
  const fingerprint = computeQuestionFingerprint({
    taskType: question.taskType,
    questionType: question.questionType,
    trainingType: question.trainingType,
    promptLead: question.promptLead,
    promptDetail: question.promptDetail,
    chartSpec: question.chartSpec,
    mapSpec: question.mapSpec,
    processSpec: question.processSpec
  })
  return {
    fingerprint,
    canonicalQuestionId: buildCanonicalQuestionId(question.taskType, fingerprint),
    shortCode: buildShortQuestionCode(question.taskType, fingerprint),
    canonicalizationVersion: CANONICALIZATION_VERSION
  }
}

export function tokenizePromptWords(text: string): Set<string> {
  return new Set(
    normalizeCanonicalText(text)
      .replace(/[^a-z0-9\u4e00-\u9fff\s]/g, ' ')
      .split(/\s+/)
      .filter((token) => token.length >= 2)
  )
}

export function computeTokenJaccard(leftText: string, rightText: string): { similarity: number; sharedTokens: number } {
  const left = tokenizePromptWords(leftText)
  const right = tokenizePromptWords(rightText)
  if (left.size === 0 || right.size === 0) return { similarity: 0, sharedTokens: 0 }
  let shared = 0
  for (const token of left) {
    if (right.has(token)) shared += 1
  }
  const union = left.size + right.size - shared
  return {
    similarity: union > 0 ? shared / union : 0,
    sharedTokens: shared
  }
}

export type NearDuplicateCandidate = {
  canonicalQuestionId: string
  similarity: number
  sharedTokens: number
}

/**
 * Flags high-similarity candidates for review without ever auto-merging uncalibrated similarity.
 */
export function findNearDuplicateCandidates(
  targetPrompt: string,
  targetCanonicalId: string,
  existing: ReadonlyArray<{ canonicalQuestionId: string; promptText: string }>,
  options: { minSharedTokens?: number; minSimilarity?: number; limit?: number } = {}
): NearDuplicateCandidate[] {
  const minShared = options.minSharedTokens ?? 8
  const minSimilarity = options.minSimilarity ?? 0.8
  const limit = options.limit ?? 10
  const matches: NearDuplicateCandidate[] = []

  for (const item of existing) {
    if (item.canonicalQuestionId === targetCanonicalId) continue
    const { similarity, sharedTokens } = computeTokenJaccard(targetPrompt, item.promptText)
    if (sharedTokens >= minShared && similarity >= minSimilarity) {
      matches.push({
        canonicalQuestionId: item.canonicalQuestionId,
        similarity: Number(similarity.toFixed(4)),
        sharedTokens
      })
    }
  }

  return matches
    .sort((a, b) => b.similarity - a.similarity || b.sharedTokens - a.sharedTokens)
    .slice(0, limit)
}
