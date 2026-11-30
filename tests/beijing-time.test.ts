import test from 'node:test'
import assert from 'node:assert/strict'
import {
  addDaysToDateKey,
  formatBeijingDate,
  formatBeijingDateTime,
  getBeijingDateKey,
  getBeijingMonthKey,
  getBeijingWeekday,
  LEARNING_TIME_ZONE
} from '../lib/date-utils'
import { learningAnalytics } from '../lib/adaptive-learning/scoring'
import { scoreCardFromRecord } from '../lib/share-cards'
import { websiteDemo } from '../lib/website-demo'

test('Beijing time (Asia/Shanghai) boundary at 15:59:59Z vs 16:00:00Z crosses natural day accurately', () => {
  assert.equal(LEARNING_TIME_ZONE, 'Asia/Shanghai')
  // 2026-11-30 23:59:59 CST
  assert.equal(getBeijingDateKey('2026-11-30T15:59:59.000Z'), '2026-11-30')
  assert.equal(getBeijingMonthKey('2026-11-30T15:59:59.000Z'), '2026-11')
  assert.equal(formatBeijingDateTime('2026-11-30T15:59:59.000Z'), '2026-11-30 23:59')

  // 2026-12-01 00:00:00 CST (month rollover!)
  assert.equal(getBeijingDateKey('2026-11-30T16:00:00.000Z'), '2026-12-01')
  assert.equal(getBeijingMonthKey('2026-11-30T16:00:00.000Z'), '2026-12')
  assert.equal(formatBeijingDateTime('2026-11-30T16:00:00.000Z'), '2026-12-01 00:00')
})

test('Beijing time handles New Year rollover at 2026-12-31T16:00:00Z cleanly', () => {
  assert.equal(getBeijingDateKey('2026-12-31T15:59:59.000Z'), '2026-12-31')
  assert.equal(getBeijingDateKey('2026-12-31T16:00:00.000Z'), '2027-01-01')
  assert.equal(getBeijingMonthKey('2026-12-31T16:00:00.000Z'), '2027-01')
  assert.equal(formatBeijingDate('2026-12-31T16:00:00.000Z'), '2027-01-01')
  // 2027-01-01 is Friday (5)
  assert.equal(getBeijingWeekday('2026-12-31T16:00:00.000Z'), 5)
})

test('Share card dates and 14-day analytics bucket essays by Beijing natural day regardless of client timezone', () => {
  // Submitted at 2026-11-30 17:30 UTC -> 2026-12-01 01:30 Beijing Time!
  const record = { ...websiteDemo, submittedAt: '2026-11-30T17:30:00.000Z' }
  const card = scoreCardFromRecord(record)
  assert.ok(card)
  assert.equal(card.date, '2026-12-01')

  const now = new Date('2026-12-01T02:00:00.000Z') // 2026-12-01 10:00 CST
  const analytics = learningAnalytics(
    [
      {
        id: 'e1',
        task: 'task2',
        at: '2026-11-30T17:30:00.000Z', // 2026-12-01 CST
        availableAt: '2026-11-30T17:30:00.000Z',
        mock: false,
        type: 'opinion',
        questionId: 'q1',
        criteria: [7, 7, 7, 6],
        reliability: 0.9,
        cohort: null
      }
    ],
    now,
    LEARNING_TIME_ZONE,
    '14'
  )
  assert.equal(analytics.tasks[1].trend.length, 1)
  assert.equal(analytics.tasks[1].trend[0].label, '2026-12-01')
  assert.equal(addDaysToDateKey('2026-11-30', 1), '2026-12-01')
})
