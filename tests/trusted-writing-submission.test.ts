import test from 'node:test'
import assert from 'node:assert/strict'
import type { EssayEvaluation, WritingRecord } from '../lib/writing-record-types'
import { canSaveWritingSubmission } from '../lib/trusted-writing-submission'

const score = { overallBand: '6.5' } as EssayEvaluation
const signed = { ...score, scoring: { assessmentId: 'receipt', algorithmVersion: 'ielts-writing-raw-v1',
  rawOverall: 6.5, displayOverall: 6.5 } } as EssayEvaluation
const task1 = { ...signed, taskAchievement: { score: '6.5' }, coherenceCohesion: { score: '6.5' },
  lexicalResource: { score: '6.5' }, grammaticalRangeAccuracy: { score: '6.5' } } as EssayEvaluation
const task2 = { ...task1, taskAchievement: undefined, taskResponse: { score: '6.5' } } as EssayEvaluation
const base = { taskType: 'task2', evaluation: score, prompt: 'Task 2 question.', originalEssay: 'Same source.' } as WritingRecord

test('a new client-supplied score must carry an assessment receipt', () => {
  assert.equal(canSaveWritingSubmission(base, null), false)
  assert.equal(canSaveWritingSubmission({ ...base, evaluation: signed }, null), true)
  assert.equal(canSaveWritingSubmission({ ...base, evaluation: {} as EssayEvaluation }, null), true)
})

test('historical unsigned score saves preserve the original score and source', () => {
  assert.equal(canSaveWritingSubmission({ ...base, evaluation: { ...score, summary: 'Other report details.' } }, base), true)
  assert.equal(canSaveWritingSubmission({ ...base, evaluation: { ...score, overallBand: '9' } }, base), false)
  assert.equal(canSaveWritingSubmission({ ...base, originalEssay: 'Unrelated.' }, base), false)
})

test('an incomplete signed mock cannot carry a combined band and a complete one uses weighted criteria', () => {
  const mock = { taskType: 'mock', evaluation: score, components: { task1: { evaluation: task1 } } } as WritingRecord
  assert.equal(canSaveWritingSubmission(mock, null), false)
  assert.equal(canSaveWritingSubmission({ ...mock, evaluation: {} as EssayEvaluation }, null), true)
  const completed = { ...mock, components: { ...mock.components, task2: { evaluation: task2 } } } as WritingRecord
  assert.equal(canSaveWritingSubmission(completed, null), true)
  assert.equal(canSaveWritingSubmission({ ...completed, evaluation: { overallBand: '9' } as EssayEvaluation }, null), false)
})
