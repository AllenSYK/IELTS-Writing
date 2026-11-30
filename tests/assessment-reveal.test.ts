import test from 'node:test'
import assert from 'node:assert/strict'
import {
  extractRevealResultFromRecord,
  INITIAL_ASSESSMENT_REVEAL_STATE,
  isAssessmentRevealBusy,
  isAssessmentRevealOverlayOpen,
  transitionAssessmentReveal
} from '../lib/assessment-reveal-state'
import { websiteDemo } from '../lib/website-demo'

test('AssessmentReveal state machine enforces legal grading lifecycle and double-submit protection', () => {
  let state = INITIAL_ASSESSMENT_REVEAL_STATE
  assert.equal(isAssessmentRevealOverlayOpen(state.phase), false)
  assert.equal(isAssessmentRevealBusy(state.phase), false)

  state = transitionAssessmentReveal(state, { type: 'OPEN_CONFIRM' })
  assert.equal(state.phase, 'confirming')
  assert.equal(isAssessmentRevealOverlayOpen(state.phase), false)

  state = transitionAssessmentReveal(state, { type: 'START_SUBMIT' })
  assert.equal(state.phase, 'submitting')
  assert.equal(isAssessmentRevealBusy(state.phase), true)
  assert.equal(isAssessmentRevealOverlayOpen(state.phase), true)

  // Second submit while busy is ignored (double-submit guard)
  const duplicateSubmit = transitionAssessmentReveal(state, { type: 'START_SUBMIT', stageLabel: 'duplicate' })
  assert.equal(duplicateSubmit, state)

  state = transitionAssessmentReveal(state, { type: 'ENTER_PROCESSING' })
  assert.equal(state.phase, 'processing')

  const extracted = extractRevealResultFromRecord({ ...websiteDemo, id: 'rec-001' })
  assert.ok(extracted)
  assert.equal(extracted.overallBand, '7')
  assert.equal(extracted.criteria.length, 4)

  state = transitionAssessmentReveal(state, { type: 'RESULT_PERSISTED', result: extracted })
  assert.equal(state.phase, 'ready')

  state = transitionAssessmentReveal(state, { type: 'BEGIN_REVEAL' })
  assert.equal(state.phase, 'revealing')

  state = transitionAssessmentReveal(state, { type: 'OPEN_REPORT' })
  assert.equal(state.phase, 'report')
  assert.equal(isAssessmentRevealOverlayOpen(state.phase), false)
})

test('AssessmentReveal blocks fake reveal without real band score and handles truthful cancel & failure cleanly', () => {
  let state = transitionAssessmentReveal(INITIAL_ASSESSMENT_REVEAL_STATE, { type: 'START_SUBMIT' })
  state = transitionAssessmentReveal(state, { type: 'ENTER_PROCESSING' })

  // Guard: empty or '—' band score must NOT reveal
  const invalidReveal = transitionAssessmentReveal(state, {
    type: 'RESULT_PERSISTED',
    result: { recordId: 'rec-bad', taskMode: 'task2', title: 'Bad', overallBand: '—', criteria: [] }
  })
  assert.equal(invalidReveal.phase, 'failed')

  // Truthful cancel flow
  const canceling = transitionAssessmentReveal(state, { type: 'REQUEST_CANCEL' })
  assert.equal(canceling.phase, 'cancel_requested')
  assert.ok(canceling.cancelNotice?.includes('历史记录'))

  const canceled = transitionAssessmentReveal(canceling, { type: 'CONFIRM_CANCELED' })
  assert.equal(canceled.phase, 'canceled')

  // If real result persisted right as cancel was requested, honestly transition to ready so user doesn't lose result
  const realResult = extractRevealResultFromRecord({ ...websiteDemo, id: 'rec-race' })!
  const racedReady = transitionAssessmentReveal(canceling, { type: 'RESULT_PERSISTED', result: realResult })
  assert.equal(racedReady.phase, 'ready')

  // Failed state keeps recoverable path back to editor or retry
  const failed = transitionAssessmentReveal(state, { type: 'FAIL', message: '网络超时' })
  assert.equal(failed.phase, 'failed')
  assert.equal(failed.errorMessage, '网络超时')
  const retry = transitionAssessmentReveal(failed, { type: 'START_SUBMIT' })
  assert.equal(retry.phase, 'submitting')
})

test('extractRevealResultFromRecord rejects unscored or zero-band records', () => {
  const zeroRecord = {
    ...websiteDemo,
    id: 'rec-zero',
    evaluation: { ...websiteDemo.evaluation, overallBand: '0', bandEstimate: '0' }
  }
  assert.equal(extractRevealResultFromRecord(zeroRecord), null)
})
