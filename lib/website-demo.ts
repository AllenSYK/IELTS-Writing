import { calculateTaskScore } from '@/lib/ielts-scoring'
import type { EssayAnnotation, WritingRecord } from '@/lib/writing-record-types'

// Original teaching case authored for the public demo and assessed against the four writing criteria.
// The data has no account, storage, supplier, or application record identifier.
const prompt = 'Some cities are investing in public buses instead of building more roads. To what extent do you agree or disagree with this approach?'
const essay = `Many cities face longer journeys as their population grows. Some respond by widening roads, while others invest in buses. I agree that buses should generally be given priority, especially where people travel to the same employment centres.

First, a bus can transport far more people than a private car uses the same space. If buses arrive frequently and have a separate lane, a journey to work becomes more predictable. As a result, some drivers may leave their cars at home. This is particularly important in crowded districts, where more space for cars can be created only by cutting into pavements or removing trees. The benefits therefore extend to people who continue to walk or cycle.

Public transport also gives residents without a car access to a wider range of jobs. For example, a hospital cleaner who finishes after midnight can accept a shift if there is a bus home. However, this benefit depends on the timetable as much as the number of vehicles. A city which spends all its money on new buses but does not pay for evening services may achieve little for these workers.

Road improvements can still be justified in places where settlements are too widely spread for a regular bus route. In these cases, repairs can make travel safer for everyone, including bus passengers and delivery drivers. The important distinction is between maintaining the network and expanding it whenever congestion increases.

In conclusion, cities should favour useful and reliable bus services. Road improvements have a role in particular circumstances, but they should respond to clear local needs.`

const criteria = {
  taskResponse: { score: '7', feedback: '全文保持优先发展公交的立场，并用容量和就业可达性展开两条理由。', evidence: ['buses should generally be given priority'], whyNotHigher: '可用更具体的判断标准说明哪些地区适合优先建设公交。' },
  coherenceCohesion: { score: '7', feedback: '各正文段落有明确主题。道路维护的反面情况回到总体主张。', evidence: ['The important distinction is between maintaining the network and expanding it whenever congestion increases.'], whyNotHigher: '可在就业段末补一句，说明夜间运营如何纳入优先投资。' },
  lexicalResource: { score: '7', feedback: '能使用 separate lane、employment centres 和 road improvements 等贴合语境的词组。', evidence: ['access to a wider range of jobs'], whyNotHigher: '可进一步区分路面空间、车辆容量与班次频率。' },
  grammaticalRangeAccuracy: { score: '6', feedback: '条件句、定语从句和并列结构丰富。首个正文段的比较句连接不完整。', evidence: ['a bus can transport far more people than a private car uses the same space'], whyNotHigher: '用 while 引出空间条件，再检查比较句的主语和谓语。' }
}

const correction = 'than a private car while using the same amount of space'
const source = 'than a private car uses the same space'
const start = essay.indexOf(source)
const annotation: EssayAnnotation = {
  id: 'demo-comparison', start, end: start + source.length, originalText: source,
  replacement: correction, category: 'sentence-structure', severity: 'medium',
  scoreCriterion: 'Grammatical Range and Accuracy',
  explanationZh: '比较句已由 than 引出，后半句还需要用 while 连接占用空间这一条件。',
  impactOnScore: '两个谓语挨在一起，弱化了比较的准确性。',
  suggestion: '用 while using 说明两者占用同等空间这一前提。'
}

const result = calculateTaskScore(Object.values(criteria).map(({ score }) => score))!
const band = String(result.displayOverall)

export const websiteDemo: WritingRecord = {
  id: 'public-demo-original-writing',
  deviceId: '',
  taskType: 'task2',
  title: 'Public transport and city roads',
  prompt, essay,
  durationSeconds: 0,
  wordCount: essay.split(/\s+/).length,
  submittedAt: '',
  evaluation: {
    overallBand: band, bandEstimate: band,
    criteria, annotations: [annotation],
    correctedEssay: essay.replace(source, correction),
    summary: '立场明确，并且解释了公交班次对通勤和就业的作用。两个主要论点都得到展开，随后说明了仍应维护道路的情形。首个比较句的从句连接需要调整，其他位置多数表达清楚。',
    strengths: ['使用夜班工作人员的例子说明公交服务时间的影响。'],
    nextSteps: ['检查带 than 的比较句，明确比较对象及成立条件。'],
    feedback: []
  }
}
