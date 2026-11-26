import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gradeErrorRubric, readErrorReviewToken, ruleBasedErrorAssessment, signErrorReview } from '../lib/error-notebook-review'
import { getErrorExerciseKind, usableCorrection, type ErrorExercise } from '../lib/error-notebook-types'

import { extractErrorsFromRecord } from '../lib/error-extraction'
import type { EssayAnnotation, EssayEvaluation, WritingRecord } from '../lib/writing-record-types'

const tense = {
  original: 'In 2010, sales increase sharply.',
  reference: 'In 2010, sales increased sharply.',
  explanation: '已结束的时间段用过去时。',
  sourceRecordId: null
} satisfies ErrorExercise

test('objective checks reject unchanged answers and leave valid alternatives to the rubric', () => {
  assert.equal(ruleBasedErrorAssessment(tense, '  In 2010, sales  increase sharply.\n')?.result, 'incorrect')
  assert.equal(ruleBasedErrorAssessment(tense, tense.reference)?.result, 'correct')
  assert.equal(ruleBasedErrorAssessment(tense, 'Sales rose sharply in 2010.'), null)
  assert.equal(ruleBasedErrorAssessment(tense, 'In 2010, sales increased only slightly.'), null)
  assert.equal(ruleBasedErrorAssessment({ ...tense, original: 'its', reference: "it's" }, "it's")?.result, 'correct')
})

test('rubric accepts repaired equivalent expressions and rejects unchanged meaning or missing data', () => {
  const valid = { targetFixed: true, grammarCorrect: true, meaningPreserved: true, feedback: '过去时和原意均正确。' }
  assert.equal(gradeErrorRubric(valid).result, 'correct')
  assert.equal(gradeErrorRubric({ ...valid, grammarCorrect: false }).result, 'partial')
  assert.equal(gradeErrorRubric({ ...valid, meaningPreserved: false }).result, 'incorrect')
  assert.equal(gradeErrorRubric({ ...valid, targetFixed: false }).result, 'incorrect')
  assert.throws(() => gradeErrorRubric({ result: 'correct' }))
  assert.throws(() => gradeErrorRubric({ ...valid, targetFixed: 'true' }))
})

test('practice types identify the intended error categories', () => {
  assert.equal(getErrorExerciseKind('tense'), 'grammar')
  assert.equal(getErrorExerciseKind('collocation'), 'vocabulary')
  assert.equal(getErrorExerciseKind('sentence_structure'), 'rewrite')
  assert.equal(getErrorExerciseKind('overview'), 'knowledge')
})

test('server verdicts are bound to the user and pattern and reject tampering', () => {
  const previous = process.env.SUPABASE_SERVICE_ROLE_KEY
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-review-test-secret'
  try {
    const token = signErrorReview({ kind: 'assessment', userId: 'actor', patternId: 'pattern',
      attemptId: 'attempt', method: 'ai', result: 'correct' })
    const decoded = readErrorReviewToken(token, 'actor', 'pattern')
    assert.equal(decoded?.kind === 'assessment' && decoded.attemptId, 'attempt')
    assert.equal(readErrorReviewToken(token, 'other', 'pattern'), null)
    assert.equal(readErrorReviewToken(token, 'actor', 'other'), null)
    assert.equal(readErrorReviewToken(token + '.extra', 'actor', 'pattern'), null)
    const [, signature] = token.split('.')
    assert.equal(readErrorReviewToken('e30.' + signature, 'actor', 'pattern'), null)
  } finally {
    if (previous === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previous
  }
})

test('position and advice deduplicate alternative rewrites, mirrors and cross-category copies', () => {
  const intro = '🚍 '
  const repeated = 'Sales increase.'
  const essay = intro + repeated + ' ' + repeated
  const start = intro.length
  const second = essay.lastIndexOf(repeated)
  const evaluation = report([
    annotation(essay, start, start + repeated.length, 'grammar', 'Sales increased.', '过去时。'),
    annotation(essay, start, start + repeated.length, 'grammar', 'Sales rose.', '过去时。'),
    annotation(essay, start, start + repeated.length, 'vocabulary', 'Sales increased.', '改用过去式。'),
    annotation(essay, second, second + repeated.length, 'grammar', 'Sales increased.', '过去时。'),
    annotation(essay, start, start + repeated.length, 'task-response', repeated, '需要补充数据。'),
    annotation(essay, start, start + repeated.length, 'coherence', repeated, '需要补充数据！'),
    annotation(essay, start, start + repeated.length, 'cohesion', repeated, '解释前后两句的对比。')
  ])
  evaluation.sentenceErrors = evaluation.sentenceAnnotations = [{
    original: repeated, correction: 'Sales increased.', category: 'grammar', explanation: '过去时。'
  }]
  const errors = extractErrorsFromRecord(writing(essay, evaluation))
  assert.deepEqual(errors.filter((error) => error.category === 'tense').map((error) => error.sourceLocation),
    ['task2:2:17', 'task2:18:33'])
  assert.deepEqual(errors.filter((error) => error.kind === 'knowledge').map(({ category, exampleCorrect }) => [category, exampleCorrect]),
    [['task_response', null], ['cohesion', null]])
  assert.equal(errors.length, 4)
})

test('narrow and wide source excerpts for the same language edit yield a single issue', () => {
  const essay = 'Sales increase last year.'
  const errors = extractErrorsFromRecord(writing(essay, report([
    annotation(essay, 0, essay.length, 'grammar', 'Sales increased last year.', '过去时。'),
    annotation(essay, 6, 14, 'vocabulary', 'increased', '动词形式不准确。')
  ])))
  assert.equal(errors.length, 1)
  assert.equal(errors[0].category, 'tense')
})

test('different local edits can share a generic explanation without being merged', () => {
  const essay = 'Many person goes.'
  const errors = extractErrorsFromRecord(writing(essay, report([
    annotation(essay, 0, essay.length, 'grammar', 'Many people goes.', '单复数。', '这里有语法问题。'),
    annotation(essay, 0, essay.length, 'grammar', 'Many person go.', '主谓一致。', '这里有语法问题。'),
  ])))
  assert.deepEqual(errors.map((error) => error.category), ['singular_plural', 'subject_verb_agreement'])
})

test('an unchanged answer with only a copy of the original contains no practice guidance', () => {
  const essay = 'Sales rose.'
  const [error] = extractErrorsFromRecord(writing(essay, report([
    annotation(essay, 0, essay.length, 'grammar', essay, '暂无中文解释。', '建议改为：' + essay)
  ])))
  assert.equal(error.exampleCorrect, null)
  assert.equal(error.guidance, null)
  assert.equal(error.explanation, null)
})

test('a legacy lexical projection of a task-response annotation stays in its scoring dimension', () => {
  const essay = 'My city started a free public transport trial.'
  const correction = 'Several cities started a free public transport trial.'
  const explanation = '例子需要与本题的立场和范围相对应。'
  const entry = { ...annotation(essay, 0, essay.length, 'style', correction, explanation, '用范围合适的例子支持主张。'),
    scoreCriterion: 'Task Response' } satisfies EssayAnnotation
  const evaluation = report([entry])
  evaluation.sentenceErrors = [{ category: 'lexical', errorType: 'style', explanation, original: essay, correction }]
  evaluation.sentenceAnnotations = [{ category: 'lexical', errorType: 'style', explanation, original: essay,
    correction, annotationId: entry.id }]
  assert.deepEqual(extractErrorsFromRecord(writing(essay, evaluation)).map((error) => [error.category, error.kind]),
    [['task_response', 'knowledge']])
})

test('mock parts keep independent locations and reason-only analysis and deletions have no reference', () => {
  const essay = 'This paragraph is off topic.'
  const a = annotation(essay, 0, essay.length, 'task-response', essay, '偏离题目。', '删除整个段落，重新围绕主题论证。')
  const b = { ...a, category: 'sentence-structure', scoreCriterion: 'Coherence and Cohesion', suggestion: '添加主题句和论据。' } satisfies EssayAnnotation
  const c = { ...a, category: 'spelling', explanationZh: '请核对拼写。', suggestion: '', replacement: '  This paragraph is off topic. \n' } satisfies EssayAnnotation
  const component = {
    title: '', prompt: '', essay, durationSeconds: 0, wordCount: 0
  }
  const errors = extractErrorsFromRecord({
    ...writing(essay, report([])), taskType: 'mock',
    components: { task1: { ...component, taskType: 'task1', evaluation: report([a]) },
      task2: { ...component, taskType: 'task2', evaluation: report([b, c]) } }
  })
  assert.deepEqual(errors.map(({ sourceLocation, kind, category, exampleCorrect }) => [sourceLocation, kind, category, exampleCorrect]), [
    ['task1:0:28', 'delete', 'task_response', null],
    ['task2:0:28', 'knowledge', 'paragraph_structure', null],
    ['task2:0:28', 'knowledge', 'spelling', null]
  ])
  assert.equal(usableCorrection('Sales rose', 'Sales rose.'), 'Sales rose.')
  assert.equal(usableCorrection('sales', 'Sales'), 'Sales')
  assert.equal(usableCorrection('sales rose', 'sales   rose'), null)
})

function annotation(
  essay: string, start: number, end: number, category: EssayAnnotation['category'], replacement: string,
  explanationZh: string, suggestion = explanationZh
): EssayAnnotation {
  return { id: `ann-${start}-${category}`, start, end, originalText: essay.slice(start, end),
    replacement, category, explanationZh, suggestion, severity: 'medium', scoreCriterion: 'Grammatical Range and Accuracy', impactOnScore: '' }
}

function report(annotations: EssayAnnotation[]): EssayEvaluation {
  return { overallBand: '5', bandEstimate: '5', annotations, feedback: [] }
}

function writing(essay: string, evaluation: EssayEvaluation): WritingRecord {
  return { id: 'fixture', deviceId: 'fixture', taskType: 'task2', title: '', prompt: '', essay, evaluation,
    submittedAt: '2026-11-26T00:00:00Z', durationSeconds: 0, wordCount: 0 }
}
