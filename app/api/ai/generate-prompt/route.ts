import { getLearningTransferRestriction } from '@/lib/privacy-consents-server'
import { z } from 'zod'
import { after } from 'next/server'
import {
  AiConfigurationError,
  AiProviderError,
  apiStatusForAiError,
  getEffectivePromptAiConfig
} from '@/lib/ai-provider'
import { generateWritingPromptWithAi } from '@/lib/writing-prompt-generation'
import { getAiWritingQuestion } from '@/lib/ai-writing-question-bank'
import { recordAiUsage } from '@/lib/ai-usage'
import { apiError, json } from '@/lib/http'
import { requireActiveWebLicense } from '@/lib/web-license/auth'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service'
import {
  DefaultPromptSelection,
  normalizeTask1ChartType,
  normalizeTask1Subtype,
  normalizeTask2EssayType,
  normalizeTask2Topic
} from '@/lib/writing-options'

export const maxDuration = 300

const ExcludePromptSchema = z.object({
  taskType: z.string().optional(),
  chartType: z.string().optional(),
  essayType: z.string().optional(),
  topic: z.string().optional(),
  questionHash: z.string().optional(),
  keywords: z.array(z.string().max(120)).max(40).optional(),
  questionText: z.string().max(2500).optional()
})

const GeneratePromptSchema = z.object({
  taskType: z.enum(['task1', 'task2']),
  selection: z.object({
    task1ChartType: z.string().optional(),
    task1Subtype: z.string().optional(),
    task2EssayType: z.string().optional(),
    task2Topic: z.string().optional()
  }).optional().default({}),
  excludePromptSummaries: z.array(ExcludePromptSchema).max(20).optional().default([])
})

export async function POST(request: Request) {
  const check = await requireActiveWebLicense()
  if (!check.ok) {
    return json(
      {
        success: false,
        code: check.code === 'NOT_AUTHENTICATED' ? 'NOT_AUTHENTICATED' : 'LICENSE_REQUIRED',
        message: check.code === 'NOT_AUTHENTICATED' ? '请先登录后再生成题目' : '请先在会员中心开通会员后再生成题目'
      },
      { status: check.status === 401 ? 401 : 403 }
    )
  }

  const restriction = await getLearningTransferRestriction(check.user.id)
  if (restriction) return restriction

  let body: z.infer<typeof GeneratePromptSchema>
  let promptModel: string | null = null
  try {
    body = GeneratePromptSchema.parse(await request.json())
  } catch (error) {
    return apiError(error, 'AI prompt generation failed.')
  }

  try {
    const selection = {
      ...DefaultPromptSelection,
      task1ChartType: normalizeTask1ChartType(body.selection.task1ChartType),
      task1Subtype: normalizeTask1Subtype(body.selection.task1Subtype),
      task2EssayType: normalizeTask2EssayType(body.selection.task2EssayType),
      task2Topic: normalizeTask2Topic(body.selection.task2Topic)
    }
    const input = {
      taskType: body.taskType,
      selection,
      excludePromptSummaries: body.excludePromptSummaries
    }
    const service = createSupabaseServiceRoleClient()
    const { question, reused } = await getAiWritingQuestion({
      service,
      userId: check.user.id,
      input,
      generate: async (promptInput) => {
        const config = await getEffectivePromptAiConfig()
        promptModel = config.model
        return generateWritingPromptWithAi(promptInput, { config })
      }
    })
    if (!reused) {
      after(() => recordAiUsage({
        check,
        action: 'generate_prompt',
        inputCharacters: JSON.stringify(body).length,
        result: question,
        model: promptModel
      }))
    }
    return json({ ok: true, question })
  } catch (error) {
    after(() => recordAiUsage({
      check,
      action: 'generate_prompt',
      inputCharacters: JSON.stringify(body).length,
      result: null,
      error,
      model: promptModel
    }))
    if (error instanceof AiConfigurationError) {
      return json({ error: 'ai_not_configured', message: 'AI 出题暂时不可用，请稍后重试。' }, { status: 503 })
    }
    if (error instanceof AiProviderError) {
      return json(
        { error: error.code, message: error.message, providerStatus: error.status },
        { status: apiStatusForAiError(error) }
      )
    }
    console.error('[ai-writing-question]', error)
    return json({ error: 'ai_prompt_unavailable', message: '暂时无法获取 AI 题目，请稍后重试。' }, { status: 503 })
  }
}
