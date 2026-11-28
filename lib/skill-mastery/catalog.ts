type Weights = Partial<Record<'TA' | 'TR' | 'CC' | 'LR' | 'GRA', number>>

const define = <const ID extends string>(id: ID, label: string, weights: Weights) => ({
  id, label, weights, group: id.startsWith('t1_') ? 'task1' : id.startsWith('t2_') ? 'task2' : 'language'
} as const)

export const WritingSkills = [
  define('t1_prompt_analysis', '审题识别', { TA: 1 }),
  define('t1_paraphrase', '题目改写', { TA: .6, LR: .4 }),
  define('t1_overview_identify', 'Overview 特征识别', { TA: 1 }),
  define('t1_overview_expression', 'Overview 表达', { TA: .8, CC: .2 }),
  define('t1_grouping', '数据分组', { TA: .4, CC: .6 }),
  define('t1_trend', '趋势描述', { TA: .6, LR: .4 }),
  define('t1_comparison', '数据比较', { TA: .7, LR: .3 }),
  define('t1_accuracy', '数据准确性', { TA: 1 }),
  define('t1_process', '流程描述', { TA: .8, CC: .2 }),
  define('t1_map', '地图描述', { TA: .8, LR: .2 }),
  define('t1_paragraphing', '段落组织', { CC: .8, TA: .2 }),
  define('t2_prompt_analysis', '审题与任务拆解', { TR: 1 }),
  define('t2_paraphrase', '开头段改写', { TR: .6, LR: .4 }),
  define('t2_position', '立场表达', { TR: 1 }),
  define('t2_topic_sentence', '主题句', { TR: .5, CC: .5 }),
  define('t2_argument', '论证发展', { TR: 1 }),
  define('t2_causal_reasoning', '因果推导', { TR: .7, CC: .3 }),
  define('t2_evidence', '例证支持', { TR: 1 }),
  define('t2_counterargument', '反方观点', { TR: 1 }),
  define('t2_multi_question', '多问回应', { TR: 1 }),
  define('t2_cohesion', '段落衔接', { CC: 1 }),
  define('t2_conclusion', '结尾总结', { TR: .7, CC: .3 }),
  define('lang_verb_form', '时态与动词形式', { GRA: 1 }),
  define('lang_agreement', '主谓一致', { GRA: 1 }),
  define('lang_article_number', '冠词与单复数', { GRA: 1 }),
  define('lang_sentence_structure', '句子结构', { GRA: .8, CC: .2 }),
  define('lang_complex_sentence', '复杂句控制', { GRA: 1 }),
  define('lang_word_accuracy', '词汇准确性', { LR: 1 }),
  define('lang_collocation', '词汇搭配', { LR: 1 }),
  define('lang_register', '正式语言', { LR: 1 }),
  define('lang_spelling_punctuation', '拼写与标点', { LR: .5, GRA: .5 })
] as const

export type SkillId = (typeof WritingSkills)[number]['id']
export type SkillTask = 'task1' | 'task2'
export const SkillIds = WritingSkills.map(({ id }) => id)
export const SkillsById = new Map<string, (typeof WritingSkills)[number]>(WritingSkills.map((skill) => [skill.id, skill]))

export const ErrorPatterns = {
  present_perfect_past_participle: ['lang_verb_form', '完成时的过去分词'],
  tense_sequence: ['lang_verb_form', '时态一致性'],
  subject_verb_agreement: ['lang_agreement', '主语与谓语一致'],
  article_plural_conflict: ['lang_article_number', '冠词与复数冲突'],
  countability: ['lang_article_number', '名词可数性'],
  sentence_fragment: ['lang_sentence_structure', '句子成分缺失'],
  run_on_sentence: ['lang_sentence_structure', '独立分句连接'],
  subordinate_clause: ['lang_complex_sentence', '从句结构'],
  word_choice: ['lang_word_accuracy', '词义选择'],
  collocation: ['lang_collocation', '词语搭配'],
  register: ['lang_register', '语域不当'],
  spelling: ['lang_spelling_punctuation', '单词拼写'],
  punctuation: ['lang_spelling_punctuation', '标点使用']
} as const satisfies Record<string, readonly [SkillId, string]>

export function skillApplies(skill: SkillId, task: SkillTask) {
  return skill.startsWith('lang_') || skill.startsWith(task === 'task1' ? 't1_' : 't2_')
}
