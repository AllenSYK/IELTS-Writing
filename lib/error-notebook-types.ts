export type ErrorCategory =
  | 'article'
  | 'tense'
  | 'subject_verb_agreement'
  | 'singular_plural'
  | 'preposition'
  | 'sentence_structure'
  | 'punctuation'
  | 'spelling'
  | 'word_choice'
  | 'collocation'
  | 'cohesion'
  | 'paragraph_structure'
  | 'task_response'
  | 'idea_development'
  | 'overview'
  | 'data_comparison'
  | 'map_tense'
  | 'process_sequence'
  | 'other'

export type ErrorPatternStatus = 'active' | 'improving' | 'consolidating' | 'mastered' | 'archived'

export type ErrorReviewType = 'rewrite' | 'fill_blank' | 'identify' | 'explain' | 'multiple_choice'

export type ErrorReviewResult = 'correct' | 'partial' | 'incorrect' | 'attempted'

export type ErrorPattern = {
  id: string
  userId: string
  category: ErrorCategory
  subcategory: string | null
  normalizedKey: string
  title: string
  description: string
  exampleWrong: string | null
  exampleCorrect: string | null
  occurrenceCount: number
  firstSeenAt: string
  lastSeenAt: string
  status: ErrorPatternStatus
  masteryLevel: number
  lastReviewedAt: string | null
  createdAt: string
  updatedAt: string
}

export type ErrorOccurrence = {
  id: string
  errorPatternId: string
  userId: string
  writingRecordId: string
  sentenceExcerpt: string | null
  correction: string | null
  explanation: string | null
  kind: ErrorExerciseKind
  createdAt: string
  sourceTitle: string | null
  sourceSubmittedAt: string | null
}

export type ErrorExerciseKind = 'grammar' | 'vocabulary' | 'rewrite' | 'knowledge' | 'delete'

export type ErrorExercisePrompt = {
  original: string
  sourceRecordId: string | null
  kind?: ErrorExerciseKind
}

export type ErrorExercise = ErrorExercisePrompt & {
  reference: string | null
  explanation: string
}

export type ErrorNotebookPattern = Pick<ErrorPattern,
  'id' | 'category' | 'subcategory' | 'title' | 'exampleWrong' |
  'occurrenceCount' | 'lastSeenAt' | 'status' | 'masteryLevel'
> & {
  exercise: ErrorExercisePrompt | null
  sourceRecordId: string | null
  nextReviewAt: string | null
  isDue: boolean
  relapseCount: number
  independentReviewCount: number
  reviewCount: number
}

export type ErrorNotebookPageData = { patterns: ErrorNotebookPattern[]; total: number; page: number; limit: number }

export type ErrorNotebookOverview = {
  recordTitle: string | null
  total: number
  due: number
  mastered: number
  frequent: { category: ErrorCategory; essays: number }[]
  recurring: { id: string; category: ErrorCategory; essays: number; relapses: number }[]
  recentlyMastered: { id: string; category: ErrorCategory; masteredAt: string }[]
  byTask: Partial<Record<'task1' | 'task2' | 'mock', number>>
  trend: { week: string; essays: number | null }[]
}

export type ErrorAssessmentMethod = 'rules' | 'ai' | 'self' | 'knowledge'

export type ErrorAssessment = {
  method: 'rules' | 'ai'
  result: Exclude<ErrorReviewResult, 'attempted'>
  feedback: string
  token: string
}

export type ErrorReviewProgress = {
  masteryLevel: number
  status: ErrorPatternStatus
  independentReviewCount: number
  nextReviewAt: string | null
  progressUpdated: boolean
  alreadySaved: boolean
}

export type ErrorCollectionStatus = {
  status: 'pending' | 'collected' | 'empty' | 'failed'
  total: number
}

export function normalizeRewriteAnswer(text: string) {
  return text.normalize('NFC').trim().replace(/\s+/g, ' ')
}

export function usableCorrection(original?: string | null, reference?: string | null) {
  const answer = reference?.trim()
  return original?.trim() && answer && normalizeRewriteAnswer(answer) !== normalizeRewriteAnswer(original) ? answer : null
}

export function isAnalysisExercise(kind: ErrorExerciseKind) {
  return kind === 'knowledge' || kind === 'delete'
}

export function getErrorExerciseKind(category: ErrorCategory): ErrorExerciseKind {
  if ((ErrorCategoryGroups.grammar.includes(category) && category !== 'sentence_structure') || category === 'map_tense') {
    return 'grammar'
  }
  if (ErrorCategoryGroups.vocabulary.includes(category)) return 'vocabulary'
  if (category === 'sentence_structure' || category === 'other') return 'rewrite'
  return 'knowledge'
}

export const ErrorExerciseLabels: Record<ErrorExerciseKind, string> = {
  grammar: '语法纠错',
  vocabulary: '词汇替换',
  rewrite: '句子改写',
  knowledge: '专项分析',
  delete: '建议删除'
}

export const ErrorExerciseInstructions: Record<ErrorExerciseKind, string> = {
  grammar: '修正原文中的目标语法错误，保留原意。',
  vocabulary: '替换目标用词、搭配或拼写，保留原意。',
  rewrite: '改写下方原文，使表达自然通顺，并保留原意。',
  knowledge: '先找出原文的问题，想一想如何改进，再查看解析。',
  delete: '先判断这段内容是否服务于文章主旨，再查看建议删除的理由。'
}

export type ErrorReview = {
  id: string
  errorPatternId: string
  userId: string
  reviewType: ErrorReviewType
  result: ErrorReviewResult
  score: number | null
  reviewedAt: string
}

export const ErrorCategoryLabels: Record<ErrorCategory, string> = {
  article: '冠词',
  tense: '时态',
  subject_verb_agreement: '主谓一致',
  singular_plural: '单复数',
  preposition: '介词',
  sentence_structure: '句子结构',
  punctuation: '标点',
  spelling: '拼写',
  word_choice: '用词',
  collocation: '搭配',
  cohesion: '衔接',
  paragraph_structure: '段落结构',
  task_response: '任务回应',
  idea_development: '论证展开',
  overview: '概述',
  data_comparison: '数据比较',
  map_tense: '地图时态',
  process_sequence: '流程顺序',
  other: '其他'
}

export const ErrorCategoryGroups: Record<string, ErrorCategory[]> = {
  grammar: ['article', 'tense', 'subject_verb_agreement', 'singular_plural', 'preposition', 'sentence_structure', 'punctuation'],
  vocabulary: ['spelling', 'word_choice', 'collocation'],
  task: ['task_response', 'idea_development', 'overview', 'data_comparison'],
  coherence: ['cohesion', 'paragraph_structure'],
  special: ['map_tense', 'process_sequence'],
  other: ['other']
}

export const ErrorCategoryGroupLabels: Record<string, string> = {
  grammar: '语法',
  vocabulary: '词汇',
  task: '任务回应',
  coherence: '连贯性',
  special: '特殊题型',
  other: '其他'
}

export const ErrorPatternStatusLabels: Record<ErrorPatternStatus, string> = {
  active: '待学习',
  improving: '学习中',
  consolidating: '巩固中',
  mastered: '已掌握',
  archived: '已归档'
}

export const ErrorReviewTypeLabels: Record<ErrorReviewType, string> = {
  rewrite: '改写句子',
  fill_blank: '填空',
  identify: '识别错误',
  explain: '解释原因',
  multiple_choice: '选择题'
}
