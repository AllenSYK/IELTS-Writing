import { isResolvedAnnotation } from './essay-annotations'
import {
  ErrorCategoryLabels, getErrorExerciseKind, isAnalysisExercise, normalizeRewriteAnswer, usableCorrection,
  type ErrorCategory, type ErrorExerciseKind
} from './error-notebook-types'
import type { WritingRecord, EssayAnnotation, SentenceError } from './writing-record-types'

export type ExtractedError = {
  category: ErrorCategory
  title: string
  description: string
  exampleWrong: string | null
  exampleCorrect: string | null
  sentenceExcerpt: string | null
  explanation: string | null
  guidance: string | null
  kind: ErrorExerciseKind
  sourceLocation: string | null
  sourcePart: WritingRecord['taskType']
  sourceAnchor: string | null
}

const CategoryMapping: Record<string, ErrorCategory> = {
  'article': 'article',
  'articles': 'article',
  '冠词': 'article',
  'tense': 'tense',
  'tenses': 'tense',
  '时态': 'tense',
  'subject_verb_agreement': 'subject_verb_agreement',
  '主谓一致': 'subject_verb_agreement',
  'singular_plural': 'singular_plural',
  '单复数': 'singular_plural',
  'preposition': 'preposition',
  'prepositions': 'preposition',
  '介词': 'preposition',
  'sentence_structure': 'sentence_structure',
  'sentence-structure': 'sentence_structure',
  '句子结构': 'sentence_structure',
  'punctuation': 'punctuation',
  '标点': 'punctuation',
  'spelling': 'spelling',
  '拼写': 'spelling',
  'word_choice': 'word_choice',
  'vocabulary': 'word_choice',
  'style': 'sentence_structure',
  'repetition': 'word_choice',
  '用词': 'word_choice',
  'collocation': 'collocation',
  '搭配': 'collocation',
  'cohesion': 'cohesion',
  'coherence': 'cohesion',
  'paragraph_structure': 'paragraph_structure',
  '段落结构': 'paragraph_structure',
  'unclear_expression': 'sentence_structure',
  '衔接': 'cohesion',
  'task_response': 'task_response',
  'task-response': 'task_response',
  'task_achievement': 'task_response',
  '任务回应': 'task_response',
  'idea_development': 'idea_development',
  '论证展开': 'idea_development',
  'overview': 'overview',
  '概述': 'overview',
  'data_comparison': 'data_comparison',
  '数据比较': 'data_comparison',
  'map_tense': 'map_tense',
  '地图时态': 'map_tense',
  'process_sequence': 'process_sequence',
  '流程顺序': 'process_sequence',
  'grammar': 'sentence_structure',
  'lexical': 'word_choice',
  'task': 'task_response',
  'other': 'other'
}

export function normalizeErrorCategory(raw: string): ErrorCategory {
  const key = raw.toLowerCase().trim().replace(/[\s-]+/g, '_')
  return CategoryMapping[key] ?? 'other'
}

function normalizedText(value: string | null | undefined) {
  return (value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[“”‘’'"`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 180)
}

export function buildNormalizedKey(
  category: ErrorCategory,
  title: string,
  exampleWrong?: string | null,
  exampleCorrect?: string | null
): string {
  const contentKey = [normalizedText(exampleWrong), normalizedText(exampleCorrect)]
    .filter(Boolean)
    .join('=>')
  return `${category}:${contentKey || normalizedText(title) || 'unknown'}`
}

const GrammarKnowledgePoints: ReadonlyArray<[ErrorCategory, RegExp]> = [
  ['subject_verb_agreement', /主谓一致|谓语动词.{0,16}一致|第三人称单数|(?:单数|复数)主语|主语.{0,12}(单数|复数).{0,12}动词|subject[-\s]+verb agreement|third.person singular/i],
  ['singular_plural', /单复数|复数形式|可数名词|noun number|singular[-/ ]plural|plural noun/i],
  ['article', /冠词|\b(?:definite |indefinite )?articles?\b/i],
  ['preposition', /介词|\bprepositions?\b/i],
  ['tense', /时态|过去式|过去时|现在时|完成时|\btense\b|past participle/i]
]

function specificGrammarCategory(explanation: string): ErrorCategory {
  return GrammarKnowledgePoints.find(([, terms]) => terms.test(explanation))?.[0] ?? 'sentence_structure'
}

type Span = { start: number; end: number }
type Candidate = Omit<ExtractedError, 'sourceLocation' | 'sourcePart' | 'sourceAnchor'> & {
  span: Span | null
  anchor: string
  reason: string | null
}

const DeletionAdvice = /^(?:建议|可|请|应|应当|需要)?\s*(?:直接|整段|完全)?(?:删除|删去|删掉|移除)(?=$|[，。！:：\s]|(?:这|该|此|本)(?:一)?(?:段|句)|整段|整个段落|该段落|全文)|^(?:please\s+)?(?:delete|remove|omit)\b(?:\s+(?:this|the|that|entire|whole)\b|\s*[.!]?$)/i
const PlaceholderAdvice = /^(?:暂无(?:中文)?(?:解释|说明|描述|解析)|无|none|n\/a)[。.!！]?$/i

function adviceText(value: string | undefined, original: string) {
  const text = value?.trim()
  return text && !PlaceholderAdvice.test(text)
    && normalizeRewriteAnswer(text.replace(/^建议改为[：:]\s*/, '')) !== normalizeRewriteAnswer(original) ? text : null
}

function adviceIdentity(value?: string | null) {
  return normalizeRewriteAnswer(value ?? '').toLowerCase().replace(/[。.!！]+$/, '')
}

function makeCandidate(
  category: ErrorCategory, original: string, replacement: string | undefined,
  explanation: string | undefined, suggestion: string | undefined, span: Span | null, anchor: string,
  action?: 'delete'
): Candidate {
  const wrong = original.trim()
  const correction = usableCorrection(wrong, replacement)
  const reason = adviceText(explanation, wrong)
  const advice = adviceText(suggestion, wrong)
  const deletion = action === 'delete' || (!correction && [advice, reason].some((text) => text && DeletionAdvice.test(text)))
  const guidance = advice && adviceIdentity(advice.replace(/^建议改为[：:]\s*/, '')) !== adviceIdentity(correction)
    ? advice : reason
  const description = reason && adviceIdentity(reason) !== adviceIdentity(guidance)
    ? [reason, guidance].filter(Boolean).join('\n') : guidance ?? ''
  return {
    category, title: ErrorCategoryLabels[category], description, exampleWrong: wrong || null,
    exampleCorrect: deletion ? null : correction, sentenceExcerpt: wrong || null,
    explanation: description || null, guidance, kind: deletion ? 'delete' : correction ? getErrorExerciseKind(category) : 'knowledge',
    span, anchor, reason
  }
}

function uniqueSpan(essay: string, original: string, sentence?: string): Span | null {
  if (!original) return null
  const contextStart = sentence ? essay.indexOf(sentence) : -1
  const uniqueContext = sentence && contextStart >= 0 && essay.indexOf(sentence, contextStart + 1) < 0
  const text = uniqueContext ? sentence : essay
  const start = text.indexOf(original)
  if (start < 0 || text.indexOf(original, start + 1) >= 0) return null
  const offset = uniqueContext ? contextStart : 0
  return { start: offset + start, end: offset + start + original.length }
}

function extractFromAnnotation(ann: EssayAnnotation, essay: string): Candidate {
  let category = ann.category === 'grammar'
    ? specificGrammarCategory([ann.explanationZh, ann.explanationEn, ann.suggestion].filter(Boolean).join(' '))
    : normalizeErrorCategory(ann.category)
  if (category === 'sentence_structure' && ann.category !== 'grammar') {
    if (ann.scoreCriterion === 'Coherence and Cohesion') category = 'paragraph_structure'
    if (ann.scoreCriterion === 'Task Response' || ann.scoreCriterion === 'Task Achievement') category = 'task_response'
  }
  return makeCandidate(category, ann.originalText, ann.replacement, ann.explanationZh || ann.explanationEn,
    ann.suggestion, isResolvedAnnotation(ann, essay) ? { start: ann.start, end: ann.end } : uniqueSpan(essay, ann.originalText),
    ann.blockId ?? String(ann.blockIndex ?? ''), ann.action)
}

function extractFromSentenceError(err: SentenceError, essay: string): Candidate {
  const specificCategory = normalizeErrorCategory(err.errorType || '')
  let category = normalizeErrorCategory(err.category)
  if (specificCategory !== 'other' && specificCategory !== 'sentence_structure' && specificCategory !== 'word_choice') {
    category = specificCategory
  } else if (category === 'sentence_structure') {
    category = specificGrammarCategory([err.chineseExplanation, err.explanation].filter(Boolean).join(' '))
  }
  return makeCandidate(category, err.original, err.correction, err.chineseExplanation || err.explanation,
    undefined, uniqueSpan(essay, err.original, err.sentence), err.sentence ?? '')
}

function sameCorrection(a: Candidate, b: Candidate) {
  return a.exampleCorrect !== null && b.exampleCorrect !== null
    && normalizeRewriteAnswer(a.exampleCorrect) === normalizeRewriteAnswer(b.exampleCorrect)
}

function editAt(error: Candidate) {
  if (!error.span || !error.exampleWrong || !error.exampleCorrect || isAnalysisExercise(error.kind)) return null
  const original = error.exampleWrong
  const reference = error.exampleCorrect
  let prefix = 0
  while (prefix < original.length && original[prefix] === reference[prefix]) prefix += 1
  let originalEnd = original.length
  let referenceEnd = reference.length
  while (originalEnd > prefix && referenceEnd > prefix && original[originalEnd - 1] === reference[referenceEnd - 1]) {
    originalEnd -= 1
    referenceEnd -= 1
  }
  return JSON.stringify([error.span.start + prefix, error.span.start + originalEnd, reference.slice(prefix, referenceEnd)])
}

function sameGuidance(a: Candidate, b: Candidate) {
  if (!isAnalysisExercise(a.kind) && !isAnalysisExercise(b.kind)) return false
  const aGuidance = adviceIdentity(a.guidance)
  return Boolean(aGuidance && aGuidance === adviceIdentity(b.guidance))
    || Boolean(a.explanation && adviceIdentity(a.explanation) === adviceIdentity(b.explanation))
}

const BroadCategories = new Set<ErrorCategory>(['other', 'sentence_structure', 'word_choice'])

function errorPriority(error: Candidate) {
  return Number(!!error.span) * 8 + Number(error.kind === 'delete') * 4
    + Number(!!error.exampleCorrect) * 2 + Number(!BroadCategories.has(error.category))
}

function collectEvaluation(
  evaluation: WritingRecord['evaluation'], essay: string, part: WritingRecord['taskType']
): ExtractedError[] {
  const annotationIds = new Set(evaluation.annotations?.map((annotation) => annotation.id))
  const sentenceErrors = [...(evaluation.sentenceErrors ?? []), ...(evaluation.sentenceAnnotations ?? [])]
    .filter((error) => !error.annotationId || !annotationIds.has(error.annotationId))
    .map((error) => extractFromSentenceError(error, essay))
  const annotations = (evaluation.annotations ?? []).map((annotation) => {
    const error = extractFromAnnotation(annotation, essay)
    if (!BroadCategories.has(error.category) || isAnalysisExercise(error.kind)) return error
    const specific = sentenceErrors.find((legacy) => !BroadCategories.has(legacy.category) && !isAnalysisExercise(legacy.kind)
      && legacy.exampleWrong === error.exampleWrong && sameCorrection(legacy, error))
    return specific ? { ...error, category: specific.category, title: specific.title, kind: specific.kind } : error
  })
  const legacy = sentenceErrors
    .filter((error) => !annotations.some((annotation) =>
      annotation.exampleWrong === error.exampleWrong &&
      (annotation.exampleCorrect === error.exampleCorrect || annotation.kind === 'delete' && !error.exampleCorrect) &&
      (!error.span || !annotation.span || error.span.start === annotation.span.start && error.span.end === annotation.span.end) &&
      (annotation.category === error.category || sameGuidance(annotation, error)
        || (annotation.reason !== null && adviceIdentity(annotation.reason) === adviceIdentity(error.reason))
        || (!isAnalysisExercise(annotation.kind) && !isAnalysisExercise(error.kind) && sameCorrection(annotation, error) && !BroadCategories.has(annotation.category)))
    ))

  const selected: Candidate[] = []
  const edits = new Set<string>()
  for (const error of [...annotations, ...legacy].sort((a, b) => errorPriority(b) - errorPriority(a))) {
    if (!error.exampleWrong && !error.guidance) continue
    const edit = editAt(error)
    if (edit && edits.has(edit)) continue
    const duplicate = selected.some((prior) => {
      const sameLocation = error.span && prior.span
        ? error.span.start === prior.span.start && error.span.end === prior.span.end
        : !error.span && !prior.span && error.anchor === prior.anchor && error.exampleWrong === prior.exampleWrong
      return sameLocation && (error.category === prior.category || sameGuidance(error, prior)
        || (error.kind === 'delete' && prior.kind === 'delete')
        || (!isAnalysisExercise(error.kind) && !isAnalysisExercise(prior.kind) && sameCorrection(error, prior)))
    })
    if (!duplicate) {
      selected.push(error)
      if (edit) edits.add(edit)
    }
  }

  return selected.map((candidate) => {
    const {
      span, anchor, category, title, description, exampleWrong, exampleCorrect, sentenceExcerpt, explanation, guidance, kind
    } = candidate
    const sourceLocation = span
      ? `${part}:${Array.from(essay.slice(0, span.start)).length}:${Array.from(essay.slice(0, span.end)).length}`
      : null
    return {
      category, title, description, exampleWrong, exampleCorrect, sentenceExcerpt, explanation, guidance, kind,
      sourceLocation, sourcePart: part, sourceAnchor: span ? null : anchor
    }
  })
}

export function extractErrorsFromRecord(record: WritingRecord): ExtractedError[] {
  const components = record.taskType === 'mock'
    ? [record.components?.task1, record.components?.task2].filter((component) => !!component?.evaluation)
    : []
  return components.length
    ? components.flatMap((component) => collectEvaluation(component!.evaluation!, component!.essay, component!.taskType))
    : collectEvaluation(record.evaluation, record.originalEssay || record.essay, record.taskType)
}
