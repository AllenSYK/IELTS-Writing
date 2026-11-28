import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WritingSkills, SkillIds, skillApplies } from '../lib/skill-mastery/catalog'
import { buildSkillFeatures } from '../lib/skill-mastery/features'
import { buildEssayEvidence, EssayObservationSchema } from '../lib/skill-mastery/essay-evidence'
import { drillsForSkill, gradeRuleDrill, toPublicDrill } from '../lib/skill-mastery/drills'
import { fallbackTask1Questions } from '../lib/task1-fallback-questions'
import type { EssayAnnotation } from '../lib/writing-record-types'

test('31 stable skills map to exactly one unit of relevant rubric weight', () => {
  assert.equal(SkillIds.length, 31)
  assert.equal(new Set(SkillIds).size, 31)
  assert.deepEqual(['task1', 'task2', 'language'].map((group) => WritingSkills.filter((skill) => skill.group === group).length), [11, 11, 9])
  for (const skill of WritingSkills) {
    assert.equal(Object.values(skill.weights).reduce((sum, value) => sum + value, 0), 1)
    assert.equal(skillApplies(skill.id, 'task1'), skill.group !== 'task2')
    assert.equal(skillApplies(skill.id, 'task2'), skill.group !== 'task1')
  }
})

test('feature vector handles named subtypes and uses structured chart series', () => {
  const chartSpec = fallbackTask1Questions.find((source) => source.id === 'fb-line-population')?.chartSpec
  const line = buildSkillFeatures({ taskType: 'task1', questionType: 'line_chart', chartSpec })
  assert.equal(Object.keys(line).length, 31)
  assert.equal(line.t1_trend, 1)
  assert.equal(line.t1_grouping, 1)
  assert.equal(line.t1_comparison, 1)
  assert.equal(line.t1_map + line.t1_process, 0)
  assert.equal(line.lang_register, .5)
  const map = buildSkillFeatures({ taskType: 'task1', questionType: 'floor_plan' })
  assert.equal(map.t1_map, 1)
  assert.equal(map.t1_trend + map.t1_accuracy + map.t1_process, 0)
  const process = buildSkillFeatures({ taskType: 'task1', questionType: 'process' })
  assert.equal(process.t1_process, 1)
  assert.equal(process.t1_overview_expression, 1)
  const letter = buildSkillFeatures({ taskType: 'task1', questionType: 'letter' })
  assert.equal(letter.t1_overview_expression + letter.t1_overview_identify + letter.t1_grouping, 0)
  const discussion = buildSkillFeatures({ taskType: 'task2', questionType: 'discussion_opinion' })
  assert.equal(discussion.t2_counterargument, 1)
  assert.equal(discussion.t1_overview_expression, 0)
  assert.equal(buildSkillFeatures({ taskType: 'task2', questionType: 'two_part' }).t2_multi_question, 1)
})

test('only source-located, applicable and clear observations enter the essay packet', () => {
  const essay = '🧭 The figures rose. The figures rose.'
  const base = { skill: 't1_trend', quote: 'The figures rose.', result: 'correct', reason: 'The exact trend is described.', certainty: 'clear' }
  const evidence = buildEssayEvidence({ essay, task: 'task1', questionType: 'line_chart', annotations: [], observations: [
    base, base, { ...base, occurrence: 2 }, { ...base, occurrence: 3 }, { ...base, skill: 't1_process' },
    { ...base, skill: 't2_argument' }, { ...base, certainty: 'uncertain' }, { ...base, quote: 'They rose.' }
  ].map((observation) => EssayObservationSchema.parse(observation)) })
  assert.deepEqual(evidence.map(({ skill, start, codePointStart, e }) => [skill, start, codePointStart, e]), [
    ['t1_trend', 3, 2, 1], ['t1_trend', 21, 20, 1]
  ])
})

test('a compound grammar correction yields two separate evidence locations', () => {
  const essay = 'Technology has bring a significant benefits.'
  const annotation: EssayAnnotation = {
    id: 'sample', start: 0, end: essay.length, originalText: essay, replacement: 'Technology has brought significant benefits.',
    category: 'grammar', severity: 'medium', scoreCriterion: 'Grammatical Range and Accuracy',
    explanationZh: '完成时与冠词', impactOnScore: '', suggestion: '修正动词和冠词'
  }
  const evidence = buildEssayEvidence({ essay, task: 'task2', annotations: [annotation], observations: [] })
  assert.deepEqual(evidence.map(({ quote, correction, pattern }) => [quote, correction, pattern]), [
    ['has bring', 'has brought', 'present_perfect_past_participle'],
    ['a significant benefits', 'significant benefits', 'article_plural_conflict']
  ])
  for (const item of evidence) assert.equal(essay.slice(item.start, item.end), item.quote)
  assert.deepEqual(buildEssayEvidence({ essay, task: 'task2', annotations: [{ ...annotation, uncertainty: '不确定' }], observations: [] }), [])
  assert.deepEqual(buildEssayEvidence({ essay, task: 'task2', annotations: [{ ...annotation, start: 1 }], observations: [] }), [])
})

test('all skills have real drills and only the server evaluates or sees answer keys', () => {
  for (const skill of SkillIds) {
    const drills = drillsForSkill(skill)
    assert.ok(drills.length > 0, skill)
    assert.equal(new Set(drills.map((drill) => drill.id)).size, drills.length, skill)
    for (const drill of drills) {
      assert.ok(drill.stem && drill.rubric && drill.instructions)
      assert.notEqual(drill.source?.questionType, 'random')
      const publicDrill = toPublicDrill(drill)
      assert.ok(!('rubric' in publicDrill) && !('accepted' in publicDrill) && !('hint' in publicDrill))
      if (drill.accepted) {
        assert.equal(gradeRuleDrill(drill, '  ' + drill.accepted[0].toUpperCase() + ' ')?.score, 1)
        assert.equal(gradeRuleDrill(drill, 'a deliberately unrelated response')?.score, 0)
      } else assert.equal(gradeRuleDrill(drill, 'some answer'), null)
    }
  }
  const language = WritingSkills.filter((skill) => skill.group === 'language').flatMap((skill) => drillsForSkill(skill.id))
  assert.deepEqual(new Set(language.map((drill) => drill.format)), new Set(['choice', 'gap', 'correction', 'rewrite', 'paragraph']))
  const identify = drillsForSkill('t1_overview_identify').find((drill) => drill.sequence === 'identify')
  const judge = drillsForSkill('t1_overview_identify').find((drill) => drill.sequence === 'judge' && drill.questionKey === identify?.questionKey)
  const write = drillsForSkill('t1_overview_expression').find((drill) => drill.questionKey === identify?.questionKey)
  assert.ok(identify)
  assert.equal(judge?.source?.id, identify.source?.id)
  assert.equal(write?.source?.id, identify.source?.id)
  assert.equal(write?.sequence, 'write')
})
