import {
  buildPrompt,
  type WritingQuestion
} from '@/lib/ielts-questions'
import {
  buildExcludePromptSummaries,
  currentPromptProfileId,
  recordGeneratedPrompt
} from '@/lib/generated-prompt-history'
import { normalizeGeneratedQuestion } from '@/lib/writing-session'
import type { PromptHistorySummary } from '@/lib/writing-prompt-generation'
import type { PromptSelection } from '@/lib/writing-options'

type TaskType = 'task1' | 'task2'

type GeneratePromptPayload = {
  taskType: TaskType
  selection: PromptSelection
  excludePromptSummaries: PromptHistorySummary[]
}

const pendingQuestionRequests = new Map<string, Promise<WritingQuestion>>()

async function requestGeneratedQuestion(userId: string, payload: GeneratePromptPayload) {
  const requestKey = `${userId}:${JSON.stringify(payload)}`
  const existing = pendingQuestionRequests.get(requestKey)
  if (existing) return existing

  const request = (async () => {
    const response = await fetch('/api/ai/generate-prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
    const data = await response.json().catch(() => null) as unknown
    const question = data && typeof data === 'object' && 'question' in data
      ? data.question
      : undefined
    const message = data && typeof data === 'object' && 'message' in data && typeof data.message === 'string'
      ? data.message
      : data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : undefined
    if (!response.ok || !question) {
      throw new Error(message || '题目生成失败，请稍后重试。')
    }
    return normalizeGeneratedQuestion(question)
  })().finally(() => {
    pendingQuestionRequests.delete(requestKey)
  })

  pendingQuestionRequests.set(requestKey, request)
  return request
}

export async function generateQuestionForSelection({
  taskType,
  selection,
  userId,
  onNotice,
  preparedQuestion
}: {
  taskType: TaskType
  selection: PromptSelection
  userId: string
  onNotice: (message: string) => void
  preparedQuestion?: Promise<WritingQuestion>
}) {
  const userProfileId = currentPromptProfileId(userId)
  const question = await (preparedQuestion ?? requestGeneratedQuestion(userId, {
    taskType,
    selection,
    excludePromptSummaries: buildExcludePromptSummaries(taskType, userId, userProfileId, 20)
  }))
  recordGeneratedPrompt(question, selection,
    question.generatedSource === 'ai' ? 'ai' : 'static-bank', userId, userProfileId)
  if (question.generatedSource === 'local-template') onNotice('已使用题库备用题目。')
  return question
}


export async function prepareMockQuestions(
  userId: string, selection: PromptSelection, onNotice: (message: string) => void
) {
  const taskTypes = ['task1', 'task2'] as const
  const profile = currentPromptProfileId(userId)
  const result = (async () => {
    const response = await fetch('/api/ai/generate-prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tasks: taskTypes.map((taskType) => ({
        taskType, selection, excludePromptSummaries: buildExcludePromptSummaries(taskType, userId, profile, 20)
      })) })
    })
    const data = await response.json()
    if (!response.ok || !Array.isArray(data?.results)) throw new Error(data?.message || '暂时无法生成模考题目。')
    return data.results as Array<{ question?: unknown; message?: string }>
  })()
  return Promise.all(taskTypes.map((taskType, index) => generateQuestionForSelection({
    taskType, userId, selection, onNotice,
    preparedQuestion: result.then((questions) => {
      const entry = questions[index]
      if (!entry?.question) throw new Error(entry?.message || '暂时无法生成模考题目。')
      return normalizeGeneratedQuestion(entry.question)
    })
  })))
}
