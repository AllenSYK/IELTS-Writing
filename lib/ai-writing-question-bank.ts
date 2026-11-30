import { createHash, randomBytes } from 'node:crypto'
import type { WritingQuestion } from '@/lib/ielts-questions'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service'
import { AiResponseError } from '@/lib/ai-provider'
import type { PromptGenerationInput } from '@/lib/writing-prompt-generation'
import { normalizeTask2Topic } from '@/lib/writing-options'
import { canonicalIdentityForQuestion } from '@/lib/shared-question-pool/canonical'

type Service = ReturnType<typeof createSupabaseServiceRoleClient>
type Selection = Pick<PromptGenerationInput, 'taskType' | 'selection'>

export function isBankedAiWritingQuestionId(id: string) {
  return /^AI-T[12]-[0-9a-f]{64}$/.test(id)
}

function questionPrefix(taskType: WritingQuestion['taskType']) {
  return taskType === 'task1' ? 'AI-T1-' : 'AI-T2-'
}

export function numberAiWritingQuestion(question: WritingQuestion): WritingQuestion {
  if (question.taskType === 'task1') return { ...question, id: questionPrefix('task1') + canonicalIdentityForQuestion(question).fingerprint }
  const wording = [question.promptLead, question.promptDetail]
    .map((text) => text.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' '))
  const digest = createHash('sha256')
    .update(JSON.stringify([wording, question.chartSpec, question.processSpec, question.mapSpec]))
    .digest('hex')
  return { ...question, id: questionPrefix(question.taskType) + digest }
}

function selectionTag(input: Selection) {
  return input.taskType === 'task1' ? input.selection.task1Subtype : input.selection.task2Topic
}

function matchesRequestedComposition(question: WritingQuestion, input: Selection) {
  if (input.taskType !== 'task1' || input.selection.task1ChartType !== 'mixed_charts' ||
    input.selection.task1Subtype !== 'two_pies') return true
  const charts = question.chartSpec?.charts
  return question.chartSpec?.kind === 'mixed' && charts?.length === 2 &&
    charts.every(chart => chart.chartType === 'pie')
}

export async function drawAiWritingQuestion(service: Service, userId: string, input: Selection) {
  const { taskType, selection } = input
  const questionType = taskType === 'task1' ? selection.task1ChartType : selection.task2EssayType
  const tag = selectionTag(input)
  const { data, error } = await service.rpc('draw_ai_writing_question', {
    p_user_id: userId,
    p_task_type: taskType,
    p_question_type: questionType === 'random' ? null : questionType,
    p_selection_tag: tag === 'random' ? null : tag,
    p_start_id: questionPrefix(taskType) + randomBytes(32).toString('hex')
  })
  if (error) throw error
  return data as WritingQuestion | null
}

async function archiveAndReserveAiWritingQuestion(service: Service, userId: string, question: WritingQuestion, input: Selection) {
  const selectedTag = selectionTag(input)
  const tag = input.taskType === 'task2' && selectedTag === 'random'
    ? normalizeTask2Topic(question.topic)
    : selectedTag
  const { data, error } = await service.rpc('archive_and_reserve_ai_writing_question', {
    p_user_id: userId,
    p_question_id: question.id,
    p_task_type: question.taskType,
    p_question_type: question.questionType,
    p_selection_tag: tag === 'random' ? null : tag,
    p_question: question
  })
  if (error) throw error
  return data === true
}

export async function loadIssuedAiWritingQuestions(service: Service, userId: string, ids: string[]) {
  const { data: issued, error: usageError } = await service.from('ai_writing_question_usage')
    .select('question_id').eq('user_id', userId).in('question_id', ids)
  if (usageError) throw usageError
  if (!issued?.length) return new Map<string, WritingQuestion>()
  const { data, error } = await service.from('ai_writing_questions')
    .select('id, question').in('id', issued.map((row) => row.question_id))
  if (error) throw error
  return new Map((data ?? []).map((row) => [row.id as string, row.question as WritingQuestion]))
}

export async function getAiWritingQuestion({
  service,
  userId,
  input,
  generate
}: {
  service: Service
  userId: string
  input: PromptGenerationInput
  generate: (input: PromptGenerationInput) => Promise<WritingQuestion>
}) {
  const existing = await drawAiWritingQuestion(service, userId, input)
  if (existing && matchesRequestedComposition(existing, input)) return { question: existing, reused: true }

  let exclude = input.excludePromptSummaries ?? []
  for (let attempt = 0; attempt < 2; attempt++) {
    const generated = await generate({ ...input, excludePromptSummaries: exclude })
    if (!matchesRequestedComposition(generated, input)) {
      throw new AiResponseError('暂时没有可用的双饼图题目，请重试或选择另一种图表组合。', 'ai_prompt_subtype_unavailable')
    }
    if (generated.generatedSource !== 'ai') return { question: generated, reused: false }

    const question = numberAiWritingQuestion(generated)
    if (await archiveAndReserveAiWritingQuestion(service, userId, question, input)) {
      return { question, reused: false }
    }
    exclude = [{ questionText: question.promptLead + '\n' + question.promptDetail }, ...exclude]
  }
  throw new AiResponseError('模型重复生成了已抽取的题目，请重新生成。', 'ai_prompt_repeated')
}
