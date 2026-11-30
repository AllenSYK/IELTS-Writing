import { after } from 'next/server'
import { drainAdaptiveLearning } from '@/lib/adaptive-learning/server'
import { getLearningTransferRestriction } from '@/lib/privacy-consents-server'
import type { QuestionAssignments } from '@/lib/study-plan/question-allocation'
import { json } from '@/lib/http'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { requireActiveWebLicense } from '@/lib/web-license/auth'
import { excludesAutomaticQuestion, getUserCompletedQuestions } from '@/lib/shared-question-pool/completions'
import { writingQuestionFromPastPaper } from '@/lib/past-paper-practice'
import type { WritingQuestion } from '@/lib/ielts-questions'
import { pastPaperPracticeReadiness } from '@/lib/past-paper-readiness'
import { isBankedAiWritingQuestionId, loadIssuedAiWritingQuestions } from '@/lib/ai-writing-question-bank'

const questionFields = 'id, task_type, title, question_text, task1_visual_types, task1_visual_data, task2_question_type'

function questionIsReady(question: Record<string, unknown>, taskType: string) {
  const typeMatches =
    (taskType === 'task1' && question.task_type === 'task1_academic')
    || (taskType === 'task2' && question.task_type === 'task2')
  if (!typeMatches) return false
  return pastPaperPracticeReadiness({
    taskType: question.task_type as string,
    questionText: question.question_text as string,
    task1VisualTypes: question.task1_visual_types as string[] | null,
    task1VisualData: question.task1_visual_data as Record<string, unknown> | null
  }).ready
}

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const check = await requireActiveWebLicense()
  if (!check.ok) return json({ success: false, message: check.message }, { status: check.status })

  const { id } = await params
  const restriction = await getLearningTransferRestriction(check.user.id)
  if (restriction) return restriction

  const service = createSupabaseServiceRoleClient()
  const adaptive = await service.rpc('adaptive_learning_task', { p_user: check.user.id, p_id: id, p_action: 'writing' })
  if (adaptive.error && !['PGRST202', '42883'].includes(adaptive.error.code)) {
    return json({ success: false, message: '指定任务暂时无法打开，请重试。' }, { status: 503 })
  }
  if (adaptive.data?.status && adaptive.data.status !== 'missing') {
    after(() => drainAdaptiveLearning(check.user.id))
    if (adaptive.data.status !== 'ok') {
      return json({ success: false, message: '学习任务已结束或题目已变更，请返回日历。' }, { status: 409 })
    }
    const assigned = adaptive.data.assignments
    return json({ success: true, adaptive: true, timed: true, aiQuestions: { task1: assigned.task1?.question, task2: assigned.task2?.question } })
  }

  const { data: task, error: taskError } = await service
    .from('study_plan_tasks')
    .select('id, task_type, writing_mode, question_id, question_source, assigned_questions, training_reason, status')
    .eq('id', id)
    .eq('user_id', check.user.id)
    .maybeSingle()

  if (taskError || !task) {
    return json({ success: false, code: 'STUDY_PLAN_TASK_NOT_FOUND', message: '学习任务不存在。' }, { status: 404 })
  }

  const unavailable = () => json({
    success: false, message: '学习任务已结束或题目已变更，请返回日历。'
  }, { status: 409 })
  const start = async (questionId: string | null, assignments?: QuestionAssignments) => {
    const { data, error } = await service.rpc('start_legacy_writing_task', {
      p_user_id: check.user.id, p_task_id: id, p_ids: questionId, p_assignments: assignments ?? null
    })
    if (error) throw error
    return data === true
  }
  const snapshots = (...questions: WritingQuestion[]): QuestionAssignments => Object.fromEntries(questions.map(question => {
    const actual = question.generatedSource === 'ai' ? 'ai_generated' : 'question_bank'
    return [question.taskType, { question, expected: actual, actual }]
  }))

  const assigned = (task.assigned_questions ?? {}) as QuestionAssignments
  try {
    if (assigned.task1?.question || assigned.task2?.question) {
      if (!await start(task.question_id, assigned)) return unavailable()
      return json({
        success: true,
        aiQuestions: { task1: assigned.task1?.question, task2: assigned.task2?.question },
        timed: (task.training_reason as { timed?: boolean } | null)?.timed !== false
      })
    }

    if (task.task_type === 'full_test') {
      const ids = (task.question_id as string | null)?.split('+') ?? []
      if (ids.length !== 2) return json({
        success: false,
        code: 'STUDY_PLAN_FULL_TEST_QUESTION_PAIR_INCOMPLETE',
        message: '这份旧模考任务只保存了部分题目，请重新生成学习规划。'
      }, { status: 409 })

      const aiIds = ids.filter(isBankedAiWritingQuestionId)
      const bankIds = ids.filter((questionId) => !isBankedAiWritingQuestionId(questionId))
      try {
        const [issued, bank] = await Promise.all([
          aiIds.length ? loadIssuedAiWritingQuestions(service, check.user.id, aiIds) : new Map(),
          bankIds.length ? service.from('past_paper_questions').select(questionFields)
            .in('id', bankIds).eq('status', 'published').eq('is_visible', true) : { data: [], error: null }
        ])
        if (bank.error) throw bank.error
        const questions = [...issued.values(), ...(bank.data ?? []).map((question) => writingQuestionFromPastPaper({
          id: question.id, taskType: question.task_type, title: question.title, questionText: question.question_text,
          task1VisualTypes: question.task1_visual_types, task1VisualData: question.task1_visual_data,
          task2QuestionType: question.task2_question_type
        }))]
        const task1 = questions.find((question) => question.taskType === 'task1')
        const task2 = questions.find((question) => question.taskType === 'task2')
        if (task1 && task2) return await start(task.question_id, snapshots(task1, task2))
          ? json({ success: true, aiQuestions: { task1, task2 } }) : unavailable()
        return json({ success: false, message: '模考题目已变更，请重新生成学习规划。' }, { status: 409 })
      } catch {
        return json({ success: false, message: '模考题组暂时无法读取，请稍后重试。' }, { status: 503 })
      }
    }

    if (task.question_source !== 'question_bank') {
      const taskInfo = {
        id: task.id,
        taskType: task.task_type,
        writingMode: task.writing_mode,
        questionId: task.question_id,
        questionSource: task.question_source
      }
      const ids = (task.task_type === 'full_test'
        ? (task.question_id as string | null)?.split('+') ?? []
        : [task.question_id]
      ).filter((value): value is string => typeof value === 'string' && isBankedAiWritingQuestionId(value))

      if (ids.length) {
        try {
          const questions = await loadIssuedAiWritingQuestions(service, check.user.id, ids)
          if (questions.size !== ids.length) throw new Error('Assigned AI question is unavailable')
          if (!await start(task.question_id, snapshots(...questions.values()))) return unavailable()
          return json({
            success: true,
            task: taskInfo,
            question: null,
            aiQuestions: Object.fromEntries([...questions.values()].map((question) => [question.taskType, question]))
          })
        } catch (error) {
          console.error('[study-plan-ai-question-load]', { taskId: task.id, error })
          return json({ success: false, message: '已分配的 AI 题目暂时无法读取，请稍后重试。' }, { status: 503 })
        }
      }
      return json({
        success: true,
        task: taskInfo,
        question: null
      })
    }

    let question: Record<string, unknown> | null = null
    if (task.question_id) {
      const currentResult = await service
        .from('past_paper_questions')
        .select(questionFields)
        .eq('id', task.question_id)
        .eq('status', 'published')
        .eq('is_visible', true)
        .maybeSingle()
      const current = currentResult.data as Record<string, unknown> | null
      if (!currentResult.error && current && questionIsReady(current, task.task_type)) {
        question = current
      }
    }

    if (!question) {
      const expectedTaskType = task.task_type === 'task1' ? 'task1_academic' : 'task2'
      const exclusions = await getUserCompletedQuestions(service, check.user.id).catch(() => null)
      if (!exclusions) return json({ success: false, message: '暂时无法核对已完成题目。' }, { status: 503 })
      const [candidateResult, usedResult] = await Promise.all([
        service
          .from('past_paper_questions')
          .select(questionFields)
          .eq('status', 'published')
          .eq('is_visible', true)
          .eq('task_type', expectedTaskType)
          .order('published_at', { ascending: false })
          .limit(100),
        service
          .from('study_plan_tasks')
          .select('question_id')
          .eq('user_id', check.user.id)
          .not('question_id', 'is', null)
      ])

      if (candidateResult.error || usedResult.error) {
        return json({
          success: false,
          code: 'STUDY_PLAN_QUESTION_ASSIGNMENT_FAILED',
          message: '暂时无法从后台题库分配题目，请稍后重试。'
        }, { status: 500 })
      }

      const usedQuestionIds = new Set(
        (usedResult.data ?? [])
          .map((row) => row.question_id)
          .filter((value): value is string => typeof value === 'string')
      )
      question = (candidateResult.data ?? []).find((item) => {
        if (usedQuestionIds.has(item.id) || !questionIsReady(item, task.task_type)) return false
        try {
          return !excludesAutomaticQuestion(writingQuestionFromPastPaper({
            id: item.id, taskType: item.task_type, title: item.title, questionText: item.question_text,
            task1VisualTypes: item.task1_visual_types, task1VisualData: item.task1_visual_data,
            task2QuestionType: item.task2_question_type
          }), exclusions)
        } catch {
          return false
        }
      }) ?? null

      if (!question) {
        return json({
          success: false,
          code: 'STUDY_PLAN_QUESTION_BANK_EMPTY',
          message: '后台正式题库中没有数据完整的对应题型，请先补充并发布题目。'
        }, { status: 409 })
      }
    }

    const questionId = question.id as string

    const resolved = writingQuestionFromPastPaper({
      id: questionId, taskType: question.task_type as string, title: question.title as string,
      questionText: question.question_text as string, task1VisualTypes: question.task1_visual_types as string[] | null,
      task1VisualData: question.task1_visual_data as Record<string, unknown> | null, task2QuestionType: question.task2_question_type as string | null
    })
    if (!await start(questionId, snapshots(resolved))) return unavailable()
    return json({
      success: true,
      task: {
        id: task.id,
        taskType: task.task_type,
        writingMode: task.writing_mode,
        questionId,
        questionSource: task.question_source
      },
      question: {
        id: questionId,
        taskType: question.task_type,
        title: question.title,
        questionText: question.question_text,
        task1VisualTypes: question.task1_visual_types,
        task1VisualData: question.task1_visual_data,
        task2QuestionType: question.task2_question_type
      }
    })
  } catch (error) {
    console.error('[study-plan-question-allocation]', { taskId: id, error })
    return json({ success: false, message: '暂时无法核对已完成题目。' }, { status: 503 })
  }
}
