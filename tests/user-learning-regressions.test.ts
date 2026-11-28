import assert from 'node:assert/strict'
import test from 'node:test'
import { getEvaluationCacheKey } from '@/lib/ielts-evaluation'
import { writingQuestionFromPastPaper } from '@/lib/past-paper-practice'
import { studyPlanWindow } from '@/lib/study-plan-window'
import { studyPlanWritingHref } from '@/lib/study-plan-writing'
import { studyPlanCriterionLabel } from '@/lib/study-plan-types'
import { parseStoredWritingRecord } from '@/lib/writing-records'

test('a General Training past paper keeps the exact letter prompt without a figure', () => {
  const question = writingQuestionFromPastPaper({
    id: 'kuwait-regression-fixture',
    taskType: 'task1_general',
    title: 'General Training Task 1',
    questionText: 'You recently borrowed an item from a friend.\nWrite a letter to your friend explaining what happened.'
  })
  assert.equal(question.id, 'kuwait-regression-fixture')
  assert.equal(question.questionType, 'letter')
  assert.equal(question.trainingType, 'general')
  assert.match(question.promptDetail, /Write a letter/)
  assert.equal(question.chartSpec, undefined)
})

test('partially graded historical mocks retain both essays without borrowing either score', () => {
  const record = parseStoredWritingRecord({
    id: 'test-record', taskType: 'mock', title: 'Mock', prompt: '', essay: 'Both answers',
    submittedAt: '2026-11-26T08:00:00Z', durationSeconds: 3600, wordCount: 400,
    evaluation: { overallBand: '', bandEstimate: '' },
    components: {
      task1: { essay: 'First essay', evaluation: { overallBand: '5.5', bandEstimate: '5.5' } },
      task2: { essay: 'Second essay' }
    }
  })
  assert.equal(record?.components?.task1?.evaluation?.overallBand, '5.5')
  assert.equal(record?.components?.task2?.essay, 'Second essay')
  assert.equal(record?.components?.task2?.evaluation, undefined)
  assert.equal(record?.evaluation.overallBand, '')
})

test('full input and candidate identity participate in the evaluation cache key', () => {
  const prefix = 'The same introductory sentence. '.repeat(5)
  const common = { taskType: 'task2', prompt: 'Please discuss both views.' }
  const key = getEvaluationCacheKey({ ...common, essay: prefix + 'First argument', cacheScope: 'test-a' })
  assert.notEqual(key, getEvaluationCacheKey({ ...common, essay: prefix + 'Second argument', cacheScope: 'test-a' }))
  assert.notEqual(key, getEvaluationCacheKey({ ...common, essay: prefix + 'First argument', cacheScope: 'test-b' }))
})

test('expired exams roll forward and valid future dates bound the plan', () => {
  assert.deepEqual(studyPlanWindow('2026-11-26', '2026-10-01'), {
    examDate: undefined, daysToExam: null, weeks: 4, periodEnd: '2026-12-23'
  })
  assert.equal(studyPlanWindow('2026-11-26', '2026-12-01').periodEnd, '2026-11-30')
  assert.equal(studyPlanWindow('2026-11-26', '2026-02-31').weeks, 4)
})

test('banked mocks require both IDs and old criterion codes get Chinese labels', () => {
  const task = { id: 'job', taskType: 'full_test' as const, questionSource: 'question_bank' as const }
  assert.equal(studyPlanWritingHref({ ...task, questionId: 'task1-only' }), null)
  assert.equal(studyPlanWritingHref({ ...task, questionId: 'task1+task2' }), '/write/mock?studyPlanTaskId=job')
  assert.equal(studyPlanCriterionLabel('LR'), '词汇资源')
  assert.equal(studyPlanCriterionLabel('Grammatical Range and Accuracy'), '语法多样性与准确性')
})
