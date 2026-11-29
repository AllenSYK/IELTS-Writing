import assert from 'node:assert/strict'
import test from 'node:test'
import { scoreCardFromRecord, trendCardFromAnalysis } from '@/lib/share-cards'
import { isAnnouncementPage } from '@/lib/site-announcement'
import { websiteDemo } from '@/lib/website-demo'
import { isResolvedAnnotation } from '@/lib/essay-annotations'
import { resolveAuthRedirect } from '@/lib/auth/route-access'

test('the public example contains four scored criteria and a resolved annotation for the same text', () => {
  assert.equal(websiteDemo.ownerUserId, undefined)
  assert.equal(websiteDemo.evaluation.overallBand, '7')
  const [annotation] = websiteDemo.evaluation.annotations ?? []
  assert.ok(annotation && isResolvedAnnotation(annotation, websiteDemo.essay))
  assert.ok(websiteDemo.evaluation.correctedEssay?.includes(annotation.replacement!))
  assert.ok(websiteDemo.wordCount >= 250)
})

test('score card contains only validated score fields even when the report contains personal content', () => {
  const submittedAt = '2026-10-30T12:00:00.000Z'
  const record = { ...websiteDemo, ownerUserId: 'private-identity', submittedAt }
  assert.deepEqual(scoreCardFromRecord(record), {
    kind: 'score', task: 'Task 2', band: 7, date: '2026-10-30',
    scores: [{ label: 'TR', band: 7 }, { label: 'CC', band: 7 }, { label: 'LR', band: 7 }, { label: 'GRA', band: 6 }]
  })
  assert.equal(scoreCardFromRecord({ ...record, taskType: 'mock' }), null)
  assert.equal(scoreCardFromRecord({ ...record, evaluation: { ...record.evaluation, criteria: {} } }), null)
})

test('trends require actual distinct observation days and preserve data including decreases', () => {
  const first = { date: '2026-10-28', band: 6.5 }
  const second = { date: '2026-10-30', band: 6.2 }
  assert.equal(trendCardFromAnalysis('Task 2', [first]), null)
  assert.equal(trendCardFromAnalysis('Task 2', [first, first]), null)
  assert.deepEqual(trendCardFromAnalysis('Task 2', [second, first]),
    { kind: 'trend', task: 'Task 2', points: [first, second] })
})

test('claiming an announcement excludes active writing, drills, submission and checkout returns', () => {
  assert.ok(isAnnouncementPage('/practice'))
  for (const path of ['/write/task1', '/write/mock', '/study-plan/errors/skills', '/result',
    '/pricing', '/billing?checkout=success', '/billing/invitations', '/practice/upload', '/admin']) {
    assert.equal(isAnnouncementPage(path), false, path)
  }
})

test('member account link permits explicitly requested verified recovery while preserving existing redirects', () => {
  assert.equal(resolveAuthRedirect({ pathname: '/forgot-password', search: '?change=1', isAuthenticated: true, licenseActive: true }), null)
  assert.equal(resolveAuthRedirect({ pathname: '/forgot-password', isAuthenticated: true, licenseActive: true }), '/practice')
})
