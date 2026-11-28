import { z } from 'zod'
import { pastPaperPracticeReadiness } from '@/lib/past-paper-readiness'
import {
  buildUploadedWritingQuestion,
  UploadedWritingTaskResultSchema,
  type UploadedWritingTaskResult
} from '@/lib/uploaded-writing-task'

export const UploadedTextType = z.enum(['task1_general_letter', 'task2'])
export const PrivateQuestionText = z.string().trim().min(20).max(16_000).refine((text) => !text.includes('\0'))
export type RecognizedQuestion = Exclude<UploadedWritingTaskResult, { taskType: 'unknown' }>

const TextOnlyTask1Schema = z.object({
  taskType: z.literal('task1_general_letter'),
  questionText: PrivateQuestionText,
  minimumWords: z.literal(150),
  suggestedMinutes: z.literal(20),
  visuals: z.tuple([]),
  sourceImagePath: z.literal(''),
  parseStatus: z.enum(['complete', 'partial']),
  uncertainties: z.array(z.object({ location: z.string(), message: z.string() })),
  textOnly: z.literal(true)
})

export function readRecognizedQuestion(value: unknown): RecognizedQuestion | null {
  if (value && typeof value === 'object' && 'textOnly' in value) {
    const result = TextOnlyTask1Schema.safeParse(value)
    return result.success ? { ...result.data, visuals: [] } : null
  }
  const result = UploadedWritingTaskResultSchema.safeParse(value)
  return result.success && result.data.taskType !== 'unknown' ? result.data : null
}

export function recognizeTextQuestion(type: z.infer<typeof UploadedTextType>, input: unknown) {
  const questionText = PrivateQuestionText.parse(input)
  if (type === 'task2') {
    const readiness = pastPaperPracticeReadiness({ taskType: type, questionText })
    if (!readiness.ready) throw new Error(readiness.message)
    const matches = questionText.match(/[^.!?\r\n]+\?/g)?.map((question) => question.trim()) ?? []
    return UploadedWritingTaskResultSchema.parse({
      taskType: type, questionText, detectedQuestionType: matches.length > 1 ? 'two_part' : 'other',
      requirements: matches.length ? matches.slice(0, 30).map((line) => line.slice(0, 1_000)) : [questionText.slice(-1_000)]
    }) as RecognizedQuestion
  }
  return TextOnlyTask1Schema.parse({
    taskType: type, questionText, minimumWords: 150, suggestedMinutes: 20, visuals: [], sourceImagePath: '', textOnly: true,
    parseStatus: 'complete', uncertainties: []
  })
}

export function confirmedPrivateQuestion(id: string, recognized: RecognizedQuestion, questionText: string, hasImage: boolean) {
  const question = buildUploadedWritingQuestion({ uploadId: id, result: { ...recognized, questionText } })
  if (!hasImage && question.taskType === 'task1') {
    return { ...question, image: undefined, imageAlt: undefined }
  }
  return question
}
