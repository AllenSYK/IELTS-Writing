import { fallbackTask1Questions } from '@/lib/task1-fallback-questions'
import { normalizeTask1ChartType } from '@/lib/writing-options'
import type { WritingQuestion } from '@/lib/ielts-questions'
import { buildSkillFeatures } from './features'
import { SkillIds, type SkillId, type SkillTask } from './catalog'

export const DrillVersion = 'writing-drills-v1'
export type DrillFormat = 'choice' | 'gap' | 'correction' | 'rewrite' | 'paragraph'
export type Drill = {
  id: string
  version: string
  questionKey: string
  questionType: string
  skill: SkillId
  task: SkillTask
  pattern?: string
  format: DrillFormat
  difficulty: number
  instructions: string
  stem: string
  source?: WritingQuestion
  rubric: string
  hint: string
  options?: string[]
  accepted?: string[]
  sourceRevision?: string
  sequence?: 'identify' | 'judge' | 'write'
}
export type DrillResult = { score: number; feedback: string; example: string; quote?: string; observable?: boolean; scoringVersion: string; modelVersion?: string }
export type PublicDrill = Pick<Drill, 'skill' | 'format' | 'instructions' | 'stem' | 'source' | 'options' | 'sequence'>
export type DrillSession = {
  id: string
  exercise: PublicDrill
  hinted: boolean
  pattern?: string
  task: SkillTask
  answer: string | null
  result: DrillResult | null
}

const VisualRubrics: Partial<Record<SkillId, [string, string, string]>> = {
  t1_prompt_analysis: ['用英文写一句话界定图题任务。', '准确识别对象、单位或地点及范围，说明报告的是图中信息。', '先找对象、度量单位和时间。'],
  t1_paraphrase: ['用英文改写题目首句。', '保留对象、时间和度量范围，用新的结构表达，避免加入数据结论。', '尝试改变句子主语或从句结构。'],
  t1_overview_expression: ['用英文写两句 Overview。', '概括两项重要整体特征，与图一致，不罗列细节或精确数据。地图及流程允许使用与其内容相称的概述。', '先观察整体变化、极值或主要阶段。'],
  t1_grouping: ['用英文写两到三句，对可比较数据作有意义的分组。', '说明分组标准，并用至少两项事实体现组内共性或组间差异。', '先考虑趋势同向、数值接近或明显分层。'],
  t1_trend: ['挑一个序列，用英文写两句话描述整体趋势和一处变化。', '核对变化方向及转折，使用正确的时间表达，避免虚构原因。', '对照起点、终点和中间变化。'],
  t1_comparison: ['写两句话比较图中最有意义的差异。', '明确说明比较对象、共同基准与差异，并用图中事实支持。', '比较同一单位和同一时间点的数据。'],
  t1_accuracy: ['写两句带具体数值的描述。', '至少两个真实数据点，单位、时间、对象、近似表达均正确。', '先读坐标轴的单位，再定位所选数据。'],
  t1_process: ['用三到四句话描述流程的关键阶段。', '准确描述起始、顺序和终点或循环，保持事实，合理使用主动与被动语态。', '沿图中箭头走一遍再组织句子。'],
  t1_map: ['用三到四句话比较图中布局。', '准确描述至少两项新增、拆除、扩建或保留，并用方向或邻接关系定位。', '先选取稳定的参照物。'],
  t1_paragraphing: ['用两个短段落组织图中细节。', '每段有明确的组织原则，层次自然，按所给图题选择适当结构，信息不重复。', '先为每段选一个清楚的细节范围。']
}

const ArgumentRubrics: Partial<Record<SkillId, [string, string, string]>> = {
  t2_prompt_analysis: ['用英文列出本题需要回应的要求。', '指出所有明确提问、限制与评价范围，区分题干背景和作答指令。', '找出题干中的问题和表示任务的动词。'],
  t2_paraphrase: ['用英文改写题干背景，作为开头段的第一句。', '保留原命题的范围与关系，表达自然，避免歪曲立场。', '试着调整从句和句子主语。'],
  t2_position: ['写一到两句清楚表达你对题目的立场。', '明确回应评价对象，观点可辨且范围恰当，允许有限或有条件的立场。', '构思一句能够独立回答题目的主张。'],
  t2_topic_sentence: ['为一段正文写一个具体的主题句。', '主题句直接回应题目一部分，观点具体且能在一段内展开。', '把论点和它与题意的关系合成一句。'],
  t2_argument: ['写一段短正文，发展一个与你立场相关的论点。', '主张明确，后续解释推进推理并持续回应题目，允许多种立场。', '解释论点为什么成立，以及它如何支撑你的立场。'],
  t2_causal_reasoning: ['写两到四句话说明题中的一种因果关系。', '至少解释一个中间机制，因果方向清楚，避免把相关性当作因果。', '在原因和结果之间补上可以解释的中间步骤。'],
  t2_evidence: ['写三句话，提出一条主张，再用具体例子支持。', '例子与主张直接相关，交代必要情境，并解释例子如何支持主张；无需编造统计或研究。', '选一个具体场景，写出谁做了什么以及结果。'],
  t2_counterargument: ['写一小段公平呈现反方的理由，并作出回应。', '反方观点真实可辩护，回应针对其理由，与原立场一致。', '先用对方会认可的方式概括理由。'],
  t2_multi_question: ['用英语列出两问，并分别写一句直接回答。', '覆盖两个独立任务，各自回应其范围，不把两问混为一问。', '试着给两问分别加上短标题。'],
  t2_cohesion: ['写两段简短正文，每段发展一个相关观点。', '信息按逻辑推进，指代可追溯，衔接反映真实关系而不是机械堆砌连接词。', '确定两段是并列、递进还是对照关系。'],
  t2_conclusion: ['先用一句话写出你准备论证的立场，然后单独写一段结论。', '结论综合给出的立场和主要理由，直接回到题意，避免加入新的论点。', '用概括后的理由收束到原问题。']
}

const Task2Sources = [
  ['public-transit', 'discussion_opinion', 'Some people argue that cities should make public transport free. Others believe fares are necessary to maintain good services. Discuss both views and give your own opinion.'],
  ['remote-work', 'two_part', 'More employees now work remotely. What effects does this have on local businesses? What could cities do in response?'],
  ['parks', 'agree_disagree', 'Governments should spend more on public parks than on sports stadiums. To what extent do you agree or disagree?'],
  ['repair', 'two_part', 'Fewer people repair household goods than in the past. Why has this happened? What could encourage people to repair more items?'],
  ['libraries', 'discussion_opinion', 'Some people want libraries to prioritise printed books, while others believe digital services should come first. Discuss both views and give your own opinion.'],
  ['school-meals', 'two_part', 'Many schools now provide free meals. What problems can free school meals address? What challenges might schools face when introducing them?'],
  ['week', 'agree_disagree', 'Employers should introduce a four-day working week. To what extent do you agree or disagree?']
] as const

// Each item practices its own sentence or context. A new item changes the observable opportunity.
const LanguageItems: Record<string, readonly [string, string, string, string?][]> = {
  lang_verb_form: [
    ['Better street lighting has ___ (bring) more people into the town centre.', 'brought', 'has + 过去分词构成现在完成时。', 'present_perfect_past_participle'],
    ['Several local councils have ___ (take) steps to reduce traffic.', 'taken', 'take 的过去分词是 taken。', 'present_perfect_past_participle'],
    ['The new timetable has ___ (give) passengers more flexibility.', 'given', 'give 的过去分词是 given。', 'present_perfect_past_participle'],
    ['Before the bridge opened, some residents ___ (travel) an extra ten kilometres every day.', 'travelled|traveled', '已结束的过去习惯可用一般过去时。', 'tense_sequence'],
    ['When the library closed in 2020, many readers ___ (switch) to digital books.', 'switched', '时间明确落在过去，使用一般过去时。', 'tense_sequence']
  ],
  lang_agreement: [
    ['The number of households with internet access ___ (has/have) risen.', 'has', '主语中心词是单数 number。', 'subject_verb_agreement'],
    ['The results of the latest survey ___ (suggest/suggests) a gradual recovery.', 'suggest', '主语中心词 results 是复数。', 'subject_verb_agreement'],
    ['A set of maps ___ (shows/show) the proposed changes.', 'shows', '主语中心词 set 是单数。', 'subject_verb_agreement']
  ],
  lang_article_number: [
    ['Correct the quoted phrase: The investment has brought “a significant benefits”.', 'significant benefits|a significant benefit', '让冠词与名词的数一致。', 'article_plural_conflict'],
    ['Correct the quoted phrase: Students can use “an additional resources”.', 'additional resources|an additional resource', '让冠词与名词的数一致。', 'article_plural_conflict'],
    ['Correct the quoted phrase: City planners proposed “a new routes”.', 'new routes|a new route', '让冠词与名词的数一致。', 'article_plural_conflict'],
    ['Correct the quoted phrase: The report supplies “many useful informations”.', 'much useful information|a lot of useful information|useful information', 'information 为不可数名词。', 'countability'],
    ['Correct the quoted phrase: Students need “several new equipments”.', 'several new pieces of equipment|new equipment', 'equipment 为不可数名词，可用 pieces 计数。', 'countability']
  ],
  lang_sentence_structure: [
    ['Join the two ideas: The fare was reduced. More people took the bus.', 'The fare was reduced, so more people took the bus.', '用连词明确说明两个独立分句之间的关系。', 'run_on_sentence'],
    ['Turn the fragment into a complete sentence: Because the area lacks public transport.', 'People rely on cars because the area lacks public transport.', 'because 从句需要有主句支持。', 'sentence_fragment'],
    ['Fix the punctuation between the independent clauses: Demand fell, the price remained stable.', 'Demand fell, but the price remained stable.', '用连词、句号或分号连接独立分句。', 'run_on_sentence']
  ],
  lang_complex_sentence: [
    ['Combine with although: The route is longer. It is cheaper.', 'Although the route is longer, it is cheaper.', '将让步信息放进从句。', 'subordinate_clause'],
    ['Combine with whereas: Urban rents rose. Rural rents remained stable.', 'Urban rents rose, whereas rural rents remained stable.', 'whereas 表示两项之间的对照。', 'subordinate_clause'],
    ['Combine with a relative clause: The museum opened in 2001. It now attracts a million visitors a year.', 'The museum, which opened in 2001, now attracts a million visitors a year.', '用关系从句把补充信息放在先行词之后。', 'subordinate_clause']
  ],
  lang_word_accuracy: [
    ['Use the word that describes a change over time: The proportion ___ (rose/raised) steadily.', 'rose', 'rise 作不及物动词。', 'word_choice'],
    ['Describe the measured amount: The ___ (number/amount) of applicants doubled.', 'number', 'applicants 可数，用 number。', 'word_choice'],
    ['The new programme will ___ (enable/ensure) residents to access free training.', 'enable', 'enable somebody to do something 表示使某人能够做某事。', 'word_choice']
  ],
  lang_collocation: [
    ['The council will ___ (make/do) a decision next month.', 'make', 'make a decision 是常用搭配。', 'collocation'],
    ['The project could ___ (pose/place) a threat to local wildlife.', 'pose', 'pose a threat 是常用搭配。', 'collocation'],
    ['The change could have a ___ (significant/tall) effect on travel times.', 'significant', 'significant effect 可说明影响的重要性。', 'collocation']
  ],
  lang_register: [
    ['Rewrite in an academic register: A lot of kids cannot get to the library.', 'Many children cannot access the library.', '用准确、自然的正式表达，保留否定与范围。', 'register'],
    ['Rewrite in an academic register: The new route is kind of a big deal for commuters.', 'The new route is particularly important for commuters.', '用清晰的程度副词代替模糊口语。', 'register'],
    ['Rewrite in an academic register: The city has to figure out how to cut down on waste.', 'The city needs to determine how to reduce waste.', '用更正式的动词表达同一行动。', 'register']
  ],
  lang_spelling_punctuation: [
    ['Correct the spelling: enviroment', 'environment', 'environment 中 n 位于 r 后。', 'spelling'],
    ['Correct the spelling: goverment', 'government', 'govern 与 ment 拼接，保留第一个 n。', 'spelling'],
    ['Correct the spelling: neccessary', 'necessary', 'necessary 含一个 c、两个 s。', 'spelling'],
    ['Add the possessive apostrophe for more than one teacher: the teachers lounge', "the teachers' lounge", '复数 teachers 已以 s 结尾，撇号置于词尾。', 'punctuation']
  ]
}

function fromSource(source: (typeof fallbackTask1Questions)[number]): WritingQuestion {
  const type = source.chartType === 'line_graph' ? 'line_chart' : normalizeTask1ChartType(source.chartType)
  return {
    id: source.id, taskType: 'task1', questionType: type as WritingQuestion['questionType'],
    title: source.title, promptLead: source.prompt, promptDetail: source.instructions, durationMinutes: 20, wordTarget: 150,
    chartSpec: source.chartSpec, mapSpec: source.mapSpec, processSpec: source.processSpec
  }
}

export function visualDrills(question: WritingQuestion, skill: SkillId, key: string, difficulty: number, sourceRevision?: string): Drill[] {
  if (!sourceRevision && !buildSkillFeatures(question)[skill]) return []
  const rubric = VisualRubrics[skill] ?? (skill === 't1_overview_identify' ? VisualRubrics.t1_overview_expression : undefined)
  if (!rubric) return []
  const common = {
    questionKey: key, questionType: question.questionType, skill, task: 'task1' as const, source: question,
    stem: question.promptLead, sourceRevision, rubric: rubric[1], hint: rubric[2], difficulty, version: DrillVersion
  }
  const base = DrillVersion + ':' + skill + ':' + key + (sourceRevision ? ':' + sourceRevision : '')
  const chart = question.chartSpec
  if (skill === 't1_overview_identify' && chart?.kind === 'line' && chart.series?.length && chart.xAxis?.categories?.length) {
    const trends = chart.series.map((serie) => ({ name: serie.name, gain: (serie.values.at(-1) ?? 0) - (serie.values[0] ?? 0) }))
      .sort((a, b) => b.gain - a.gain)
    const [highest, second] = trends
    if (second && highest.gain > Math.max(0, second.gain)) {
      const primary = trends.every((trend) => trend.gain > 0)
        ? `All series ended above their starting levels, with ${highest.name} recording the largest net rise.`
        : `${highest.name} recorded the largest net rise between the first and last observations.`
      const choices = [
        { sequence: 'identify' as const, instructions: '哪一个序列的首末净增量最大？',
          answers: trends.slice(0, 3).map(({ name }) => name), correct: highest.name },
        { sequence: 'judge' as const, instructions: '选择符合图中事实且概括整体特征的 Overview。',
          answers: [primary, `Overall, ${second.name} recorded the largest net rise.`,
            'Overall, all values remained at their starting levels throughout.'], correct: primary }
      ]
      return [...choices.map(({ sequence, instructions, answers, correct }, index): Drill => ({
        ...common, id: base + ':' + sequence, sequence, format: 'choice', instructions,
        options: index === 0 ? [...answers.slice(1), answers[0]] : [answers[1], answers[0], answers[2]],
        accepted: [correct], rubric: '按图表首末值计算各序列的净变化，识别最主要的事实。'
      }))]
    }
  }
  if (skill === 't1_overview_identify') return []
  return [{
    ...common, id: base, format: 'paragraph', instructions: rubric[0],
    sequence: skill === 't1_overview_expression' ? 'write' : undefined
  }]
}

export function argumentDrill(skill: SkillId, key: string, type: string, stem: string, difficulty: number, revision?: string): Drill | null {
  const rubric = ArgumentRubrics[skill]
  if (!rubric) return null
  return {
    id: DrillVersion + ':' + skill + ':' + key + (revision ? ':' + revision : ''), version: DrillVersion,
    questionKey: key, questionType: type, sourceRevision: revision, skill, task: 'task2', format: 'paragraph', difficulty,
    stem, instructions: rubric[0], rubric: rubric[1], hint: rubric[2]
  }
}

const LanguageChoices: Partial<Record<SkillId, { stem: string; options: string[]; correct: string; pattern: string; feedback: string }>> = {
  lang_verb_form: {
    stem: 'The new health centre has ___ its opening hours.',
    options: ['extend', 'extended', 'extends'], correct: 'extended',
    pattern: 'present_perfect_past_participle', feedback: 'has 后接过去分词 extended。'
  },
  lang_agreement: {
    stem: 'One of the new bus routes ___ the university.',
    options: ['serve', 'are serving', 'serves'], correct: 'serves',
    pattern: 'subject_verb_agreement', feedback: '主语中心词是单数 one，谓语用 serves。'
  },
  lang_word_accuracy: {
    stem: 'Which sentence shows that the policy directly caused the increase?',
    options: ['Demand rose after the policy.', 'The policy raised demand.', 'Demand raised after the policy.'],
    correct: 'The policy raised demand.', pattern: 'word_choice',
    feedback: '及物动词 raised 明确了政策是导致需求上升的行动。'
  },
  lang_collocation: {
    stem: 'Many residents hope to ___ access to the new public services.',
    options: ['win', 'gain', 'take'], correct: 'gain', pattern: 'collocation',
    feedback: 'gain access to 是常用词组，表示获得使用机会。'
  }
}

const LanguageTransfer: Partial<Record<SkillId, [string, string, string?]>> = {
  lang_verb_form: ['Write two sentences about recent changes to your local library. Use the present perfect with two different verbs.', '两句须使用两个不同的现完时动词，助动词与过去分词正确。', 'present_perfect_past_participle'],
  lang_agreement: ['Write two sentences about public transport, using “the number of commuters” and “many commuters” as subjects.', '两句的谓语分别与单数中心词 number 和复数 commuters 一致。', 'subject_verb_agreement'],
  lang_article_number: ['Describe two benefits of better lighting. Use one singular countable noun and one plural countable noun.', '正确使用单数冠词和复数形式；避免将不定冠词置于复数名词前。', 'article_plural_conflict'],
  lang_sentence_structure: ['Write a three-sentence paragraph on why cycle lanes matter. Include a contrast between two complete ideas.', '每句语法完整，对照关系清晰，独立分句连接准确。', 'run_on_sentence'],
  lang_complex_sentence: ['Write a short paragraph about the benefits and drawbacks of online courses. Include one concession and one relative clause.', '让步从句和关系从句控制准确，修饰对象清楚。', 'subordinate_clause'],
  lang_word_accuracy: ['Write two sentences about a rise in applicant numbers. Use distinct verbs for a spontaneous increase and an increase caused by a policy.', '区分及物和不及物变化动词，主语和宾语搭配合乎句意。', 'word_choice'],
  lang_collocation: ['Write a short paragraph about a decision that could affect wildlife. Use natural verb–noun collocations for making the decision and its possible effect.', '在语境中验证至少两组自然搭配。', 'collocation'],
  lang_register: ['Write a short formal paragraph proposing a local recycling scheme to the council.', '准确表达提案及意义，使用适当的正式语域。', 'register'],
  lang_spelling_punctuation: ['Write two linked sentences about an environmental policy. Use an introductory clause and a plural possessive, with accurate punctuation.', '引导语及所有格标点恰当，单词拼写准确。', 'punctuation']
}

const GenericDrills = new Map<SkillId, Drill[]>()
function buildDrills(skill: SkillId): Drill[] {
  if (!SkillIds.includes(skill)) return []
  if (skill.startsWith('t1_')) {
    return fallbackTask1Questions.flatMap((source) => visualDrills(fromSource(source), skill, source.id, .5))
  }
  if (ArgumentRubrics[skill]) {
    return Task2Sources.flatMap(([key, type, stem]) => {
      if (!buildSkillFeatures({ taskType: 'task2', questionType: type })[skill]) return []
      const drill = argumentDrill(skill, key, type, stem, .5)
      return drill ? [drill] : []
    })
  }

  const items = LanguageItems[skill] ?? []
  const drills = items.map(([stem, solution, explanation, pattern], index): Drill => {
    const format = stem.startsWith('Correct the quoted') ? 'correction'
      : stem.includes('___') || stem.startsWith('Correct the spelling') || stem.startsWith('Add the possessive') ? 'gap' : 'rewrite'
    const accepted = format === 'rewrite' ? undefined : solution.split('|')
    const questionKey = skill + ':sentence:' + index
    return {
      id: DrillVersion + ':' + questionKey, version: DrillVersion, questionKey,
      questionType: format, skill, task: 'task2', pattern, format, difficulty: format === 'rewrite' ? .55 : .35,
      instructions: format === 'gap' ? '填写目标词或短语。' : format === 'correction' ? '只填写引号内短语的修正。' : '按要求改写完整句子。',
      stem, rubric: explanation, hint: format === 'rewrite' ? explanation
        : format === 'correction' ? '先观察冠词与后面名词的数或可数性。' : '根据句子的主语、时态和上下文确定目标形式。',
      accepted
    }
  })
  const choice = LanguageChoices[skill]
  if (choice) drills.push({
    id: DrillVersion + ':' + skill + ':choice', version: DrillVersion, questionKey: skill + ':choice',
    questionType: 'choice', task: 'task2', skill, format: 'choice', difficulty: .25, stem: choice.stem,
    instructions: '从以下选项中选出最符合语境的一项。', options: choice.options, accepted: [choice.correct],
    pattern: choice.pattern, rubric: choice.feedback, hint: '先判断整句要表达的意思，再检查目标形式。'
  })
  const transfer = LanguageTransfer[skill]
  if (transfer) drills.push({
    id: DrillVersion + ':' + skill + ':transfer', version: DrillVersion, questionKey: skill + ':transfer',
    questionType: 'paragraph', task: 'task2', skill, format: 'paragraph', difficulty: .65,
    stem: transfer[0], rubric: transfer[1], hint: transfer[1], pattern: transfer[2],
    instructions: '按要求用英文独立完成，使用适合语境的表达。'
  })
  return drills
}

export function drillsForSkill(skill: SkillId): Drill[] {
  const cached = GenericDrills.get(skill) ?? buildDrills(skill)
  GenericDrills.set(skill, cached)
  return cached.slice()
}

function canonicalAnswer(answer: string) {
  return answer.normalize('NFKC').replace(/[‘’]/g, "'").trim().replace(/\s+/g, ' ').toLowerCase()
}

export function gradeRuleDrill(drill: Drill, answer: string): DrillResult | null {
  if (!drill.accepted?.length) return null
  const correct = drill.accepted.some((value) => canonicalAnswer(value) === canonicalAnswer(answer))
  return {
    score: Number(correct), feedback: drill.rubric, example: drill.accepted[0],
    scoringVersion: 'rules-v1'
  }
}

export function toPublicDrill({ skill, format, instructions, stem, source, options, sequence }: Drill): PublicDrill {
  return { skill, format, instructions, stem, source, options, sequence }
}
