import { buildEssayEvidence } from '@/lib/skill-mastery/essay-evidence'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { assertAssessableEssay, evaluateEssayWithAi, validateScoringResult } from '@/lib/ielts-evaluation'
import { calculateMockScore, calculateTaskScore, roundToHalfBand } from '@/lib/ielts-scoring'
import { combineMockEvaluation, partialMockEvaluation } from '@/lib/writing-evaluation'
import { validateBlockAnnotationResponse } from '@/lib/essay-annotation-schema'
import { applyAcceptedAnnotationChanges } from '@/lib/essay-annotations'
import type { EssayEvaluation } from '@/lib/writing-record-types'

function report(task: 'task1' | 'task2', firstScore: number, otherScore: number, band: string): EssayEvaluation {
  const first = { score: String(firstScore), feedback: 'first' }
  const other = { score: String(otherScore), feedback: 'other' }
  return {
    overallBand: band, bandEstimate: band, feedback: [],
    criteria: {
      [task === 'task1' ? 'taskAchievement' : 'taskResponse']: first,
      coherenceCohesion: other, lexicalResource: other, grammaticalRangeAccuracy: other
    }
  }
}

test('half-bands use half-up thresholds and maintain raw precision', () => {
  assert.deepEqual([5.74999, 5.75, 6.25, 6.74999, 6.75, -1, 10].map(roundToHalfBand), [5.5, 6, 6.5, 6.5, 7, 0, 9])
  assert.deepEqual(calculateTaskScore([6, 6, 7, 6]), { rawCriteria: [6, 6, 7, 6], rawOverall: 6.25, displayOverall: 6.5 })
  assert.deepEqual(calculateTaskScore([6.5, '6.0', 6.5, 7])?.rawOverall, 6.5)
  assert.equal(calculateTaskScore([6, null, 7, 6]), null)
  assert.equal(calculateTaskScore([6, '--6', 7, 6]), null)
  assert.equal(calculateTaskScore([6, 10, 7, 6]), null)
})

test('mock weights original criteria, declines partial scores and keeps old band-only reports readable', () => {
  const first = report('task1', 5, 6, '6')
  const second = report('task2', 7, 6, '6.5')
  const combined = combineMockEvaluation(first, second)
  assert.equal(combined.scoring?.rawOverall, (5.75 + 2 * 6.25) / 3)
  assert.equal(combined.overallBand, '6')
  assert.equal(calculateMockScore(null, 6), null)
  assert.equal(partialMockEvaluation(first, 'task2').overallBand, '')
  assert.throws(() => combineMockEvaluation({ ...first, annotationVersion: 2, criteria: { taskAchievement: first.criteria?.taskAchievement } }, second))
  assert.equal(combineMockEvaluation({ overallBand: '6', bandEstimate: '6', feedback: [] }, second).overallBand, '6')
})

test('scoring requires real excerpts and refuses unassessable submissions', () => {
  const essay = 'Public transport reduces the cost of daily travel for students.'
  const criterion = { band: 6, justification: '依据', why_not_higher: '限制', evidence: ['daily travel'] }
  const audited = {
    validity: 'valid', overall_feedback: '整体评价', next_steps: ['改进段落结构'], uncertainty: '缺少图表细节',
    scores: { TR: criterion, CC: criterion, LR: criterion, GRA: criterion }
  }
  const result = validateScoringResult(audited, 'task2', essay)
  assert.deepEqual(result.lexicalResource.evidence, ['daily travel'])
  assert.equal(result.uncertainty, '缺少图表细节')
  assert.throws(() => validateScoringResult(audited, 'task2', 'A different source.'), /原文/)
  assert.throws(() => validateScoringResult({ validity: 'unassessable' }, 'task2', essay), /有效写作/)
  assert.throws(() => assertAssessableEssay('xyz '.repeat(40)), /有效英文/)
  assert.doesNotThrow(() => assertAssessableEssay(essay))
})

test('annotation occurrences must match the original and deletions leave later offsets intact', () => {
  const annotation = { blockId: 'block-one', originalText: 'daily', occurrence: 2,
    category: 'grammar', severity: 'low', scoreCriterion: 'Grammatical Range and Accuracy',
    explanationZh: '解释', impactOnScore: '影响', suggestion: '建议' }
  const response = { blockId: 'block-one', annotations: [annotation], checkedWholeBlock: true }
  assert.equal(validateBlockAnnotationResponse(response, { id: 'block-one', text: 'daily use' }).success, false)
  assert.equal(validateBlockAnnotationResponse(response, { id: 'block-one', text: 'daily travel and daily use' }).success, true)

  const original = 'extra first second'
  const changes = [
    { annotationId: 'a', start: 0, end: 6, originalText: 'extra ', replacement: '', acceptedAt: '' },
    { annotationId: 'b', start: 12, end: 18, originalText: 'second', replacement: 'last', acceptedAt: '' }
  ]
  assert.equal(applyAcceptedAnnotationChanges(original, changes, []), 'first last')
  assert.equal(original, 'extra first second')
})

test('live scoring contract is enforced through the streaming provider path', async (t) => {
  const essay = 'Public transport reduce the cost of daily travel for students and workers in the city.'
  const criterion = { band: 6, justification: '观点明确。', why_not_higher: '需要充分的论证。', evidence: ['daily travel'] }
  const calls: string[] = []
  const server = createServer(async (request, response) => {
    let raw = ''
    for await (const chunk of request) raw += chunk
    const { messages } = JSON.parse(raw) as { messages: [{ content: string }, { content: string }] }
    const block = messages[1].content.match(/^blockId: (.+)$/m)?.[1]
    calls.push(block ? 'annotation' : 'score')
    const result = block ? {
      blockId: block, checkedWholeBlock: true, annotations: [{
        blockId: block, originalText: 'reduce', replacement: 'reduces', occurrence: 1,
        category: 'grammar', severity: 'medium', scoreCriterion: 'Grammatical Range and Accuracy',
        explanationZh: '修改主谓一致。', impactOnScore: '影响语法准确性。', suggestion: '检查主语单复数。', uncertainty: null
      }]
    } : {
      validity: 'valid', overall_feedback: '可以加强论证。', next_steps: ['补充例子。'], uncertainty: null,
      scores: { TR: criterion, CC: criterion, LR: criterion, GRA: criterion },
      skill_observations: [{
        skill: 'lang_agreement', quote: 'Public transport reduce', occurrence: 1, result: 'incorrect',
        reason: '主语 transport 采用单数动词。', certainty: 'clear',
        correction: 'Public transport reduces', pattern: 'subject_verb_agreement'
      }]
    }
    response.setHeader('content-type', 'text/event-stream')
    response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(result) }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    return new Promise<void>((resolve) => server.close(() => resolve()))
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const config = { provider: 'qwen', apiKey: 'local-fixture', model: 'local-fixture', baseUrl: `http://127.0.0.1:${address.port}/v1` }
  const result = await evaluateEssayWithAi({ taskType: 'task2', essay, phase: 'full' }, { config })
  assert.deepEqual(calls.sort(), ['annotation', 'score'])
  assert.equal(result.scoring?.rawOverall, 6)
  assert.deepEqual(result.criteria?.lexicalResource?.evidence, ['daily travel'])
  assert.deepEqual(result.nextSteps, ['补充例子。'])
  assert.equal(result.annotations?.[0].start, essay.indexOf('reduce'))
  assert.equal(result.annotations?.[0].skillId, 'grammar')
  const evidence = buildEssayEvidence({ task: 'task2', essay,
    observations: result.skillObservations ?? [], annotations: result.annotations ?? [] })
  assert.deepEqual(evidence.map(({ skill, pattern, start, e }) => [skill, pattern, start, e]),
    [['lang_agreement', 'subject_verb_agreement', 0, 0]])
})
