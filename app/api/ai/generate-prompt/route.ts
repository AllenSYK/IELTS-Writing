import { promptQuotaPlan } from '@/lib/ai-quota-plans'
import { setAiQuotaPlan, withAiOperation } from '@/lib/ai-gateway'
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
import { selectOrGenerateSharedQuestion } from '@/lib/shared-question-pool/pool'
import { allocateBuiltInQuestion } from '@/lib/shared-question-pool/fallback'
import { recordAiUsage } from '@/lib/ai-usage'
import { apiError, json } from '@/lib/http'
import { requireActiveWebLicense } from '@/lib/web-license/auth'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service'
import { normalizePromptSelection } from '@/lib/prompt-request-selection'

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
    const input: unknown = await request.json()
    if (typeof input === 'object' && input !== null && 'tasks' in input) {
      const tasks = z.tuple([
        GeneratePromptSchema.extend({ taskType: z.literal('task1') }),
        GeneratePromptSchema.extend({ taskType: z.literal('task2') })
      ]).parse(input.tasks)
      return await prepareMock(request, check.user.id, check.activation.expires_at, tasks)
    }
    body = GeneratePromptSchema.parse(input)
  } catch (error) {
    return apiError(error, 'AI prompt generation failed.')
  }

  try {
    const input = promptInput(body)
    const service = createSupabaseServiceRoleClient()
    const { question, reused, canonicalQuestionId, shortCode } = await withAiOperation(
      { userId: check.user.id, request, eligible: true, eligibleUntil: check.activation.expires_at },
      () => selectOrGenerateSharedQuestion({
        service,
        userId: check.user.id,
        input,
        modelMeta: () => ({ modelId: promptModel }),
        generate: async (promptInput) => {
          const config = await getEffectivePromptAiConfig(promptInput.taskType === 'task1' ? 'task1_prompt' : 'task2_prompt')
          promptModel = config.model
          return generateWritingPromptWithAi(promptInput, { config })
        }
      })
    )
    if (!reused) {
      after(() => recordAiUsage({
        check,
        action: 'generate_prompt',
        inputCharacters: JSON.stringify(body).length,
        result: question,
        model: promptModel
      }))
    }
    return json({ ok: true, question, canonicalQuestionId, shortCode, reused })
  } catch (error) {
    after(() => recordAiUsage({
      check,
      action: 'generate_prompt',
      inputCharacters: JSON.stringify(body).length,
      result: null,
      error,
      model: promptModel
    }))
    if (error instanceof AiConfigurationError || error instanceof AiProviderError) {
      try {
        const fallback = await allocateBuiltInQuestion(createSupabaseServiceRoleClient(), check.user.id, promptInput(body))
        if (fallback) return json({ ok: true, ...fallback })
      } catch (fallbackError) {
        console.error('[built-in-question-allocation]', fallbackError)
        return json({ error: 'ai_prompt_unavailable', message: '暂时无法获取题目，请稍后重试。' }, { status: 503 })
      }
    }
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


function promptInput(body: z.infer<typeof GeneratePromptSchema>) {
  return {
    taskType: body.taskType,
    selection: normalizePromptSelection(body.selection),
    excludePromptSummaries: body.excludePromptSummaries
  }
}

async function prepareMock(request: Request, userId: string, eligibleUntil: string, tasks: z.infer<typeof GeneratePromptSchema>[]) {
  const service = createSupabaseServiceRoleClient()
  const configs = {
    task1: () => getEffectivePromptAiConfig('task1_prompt'),
    task2: () => getEffectivePromptAiConfig('task2_prompt')
  }
  const pending = new Map<keyof typeof configs, ReturnType<typeof getEffectivePromptAiConfig>>()
  function configFor(task: keyof typeof configs) {
    const current = pending.get(task) ?? configs[task]()
    pending.set(task, current)
    return current
  }
  const results = await withAiOperation({ userId, request, eligible: true, eligibleUntil, kind: 'mock_preparation' }, async () => {
    setAiQuotaPlan(async () => {
      const models = await Promise.all([configFor('task1'), configFor('task2')])
      const [first, second] = models.map(promptQuotaPlan)
      return first && second ? [first, second] : []
    })
    return Promise.allSettled(tasks.map((body) => {
      let taskModel: string | null = null
      const input = promptInput(body)
      return selectOrGenerateSharedQuestion({
        service,
        userId,
        input,
        modelMeta: () => ({ modelId: taskModel }),
        generate: async (input) => {
          const config = await configFor(input.taskType)
          taskModel = config.model
          return generateWritingPromptWithAi(input, { config })
        }
      }).catch(async (error: unknown) => {
        if (error instanceof AiConfigurationError || error instanceof AiProviderError) {
          const fallback = await allocateBuiltInQuestion(service, userId, input)
          if (fallback) return fallback
        }
        throw error
      })
    }))
  })
  return json({ results: results.map((result) => result.status === 'fulfilled' ? {
    question: result.value.question,
    canonicalQuestionId: result.value.canonicalQuestionId,
    shortCode: result.value.shortCode,
    reused: result.value.reused
  } : {
    message: result.reason instanceof AiProviderError ? result.reason.message : '题目生成失败，请稍后重试。'
  }) })
}
