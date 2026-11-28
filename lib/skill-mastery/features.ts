import { SkillIds, type SkillId, type SkillTask } from './catalog'
import type { WritingQuestion } from '@/lib/ielts-questions'

export const QuestionFeatureVersion = 'writing-features-v1'
type Weight = 0 | .25 | .5 | .75 | 1

export function buildSkillFeatures(
  question: Pick<WritingQuestion, 'taskType' | 'questionType' | 'chartSpec' | 'mapSpec' | 'processSpec'>
) {
  const task: SkillTask = question.taskType
  const type = question.questionType
  const vector = Object.fromEntries(SkillIds.map((id) => [id, 0])) as Record<SkillId, Weight>
  const language: Partial<Record<SkillId, Weight>> = {
    lang_verb_form: task === 'task1' ? .75 : .5, lang_agreement: .5, lang_article_number: .5,
    lang_sentence_structure: .75, lang_complex_sentence: task === 'task2' ? .75 : .5,
    lang_word_accuracy: .75, lang_collocation: .5, lang_register: .5, lang_spelling_punctuation: .5
  }
  Object.assign(vector, language)
  if (task === 'task1') {
    const process = type === 'process' || !!question.processSpec
    const map = ['map', 'floor_plan', 'before_after'].includes(type) || !!question.mapSpec
    const visual = type !== 'letter'
    const data = visual && !process && !map
    const chart = question.chartSpec
    const sources = chart?.charts?.length ? chart.charts : chart ? [chart] : []
    const categories = Math.max(0, ...sources.map((item) =>
      Math.max(item.xAxis?.categories?.length ?? 0, item.pieData?.length ?? 0, item.tableData?.rows?.length ?? 0)))
    const series = Math.max(0, ...sources.map((item) => item.series?.length ?? 0))
    const multiTime = sources.some((item) => {
      const kind = 'kind' in item ? item.kind : 'chartType' in item ? item.chartType : ''
      const labels = item.xAxis?.categories ?? []
      return labels.length >= 2 && (kind === 'line' || labels.every((label) => /\b\d{4}\b/.test(String(label))))
    })
    const dynamic = data && (multiTime || ['line_chart', 'dynamic_chart'].includes(type))
    Object.assign(vector, {
      t1_prompt_analysis: 1, t1_paraphrase: .75,
      t1_overview_identify: visual ? 1 : 0, t1_overview_expression: visual ? 1 : 0,
      t1_grouping: data ? (series >= 3 || categories >= 4 ? 1 : series > 1 || categories > 2 ? .75 : .5) : 0,
      t1_trend: dynamic ? 1 : 0,
      t1_comparison: data ? (series >= 3 ? 1 : series >= 2 || categories >= 2 ? .75 : .5) : map ? .5 : 0,
      t1_accuracy: data ? 1 : 0, t1_process: process ? 1 : 0, t1_map: map ? 1 : 0, t1_paragraphing: .75
    })
  } else {
    const discussion = ['discussion', 'discussion_opinion'].includes(type)
    const evaluate = ['outweigh', 'positive_negative', 'agree_disagree', 'opinion'].includes(type)
    const causes = ['cause_solution', 'problem_solution'].includes(type)
    Object.assign(vector, {
      t2_prompt_analysis: 1, t2_paraphrase: .75,
      t2_position: evaluate || discussion ? 1 : .5,
      t2_topic_sentence: .75, t2_argument: 1,
      t2_causal_reasoning: causes ? 1 : .5,
      t2_evidence: causes || discussion || evaluate ? .75 : .5,
      t2_counterargument: discussion ? 1 : evaluate || type === 'advantages_disadvantages' ? .75 : 0,
      t2_multi_question: type === 'two_part' ? 1 : causes || discussion ? .75 : 0,
      t2_cohesion: .75, t2_conclusion: .75
    })
  }
  return vector
}
