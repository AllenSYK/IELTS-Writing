import type { WritingQuestion } from '@/lib/ielts-questions'

export function writingVisualContext(question: WritingQuestion) {
  if (question.taskType !== 'task1' || question.questionType === 'letter') return undefined
  const visual = question.chartSpec ?? question.processSpec ?? question.mapSpec
  if (!visual) return undefined
  const encoded = JSON.stringify(visual)
  return encoded.length <= 24_000 ? encoded : undefined
}
