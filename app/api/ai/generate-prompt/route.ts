import { promptQuotaPlan } from '@/lib/ai-quota-plans'
import { setAiQuotaPlan, withAiOperation } from '@/lib/ai-gateway'
import { z } from 'zod'
import {
  AiConfigurationError,
  AiProviderError,
  apiStatusForAiError,
  getEffectivePromptAiConfig
} from '@/lib/ai-provider'
import { generateWritingPromptWithAi } from '@/lib/writing-prompt-generation'
import { recordAiUsage } from '@/lib/ai-usage'
import { apiError, json } from '@/lib/http'
import { requireActiveWebLicense } from '@/lib/web-license/auth'
import {
  DefaultPromptSelection,
  normalizeTask1ChartType,
  normalizeTask1Subtype,
  normalizeTask2EssayType,
  normalizeTask2Topic
} from '@/lib/writing-options'

const ExcludePromptSchema = z.object({
  taskType: z.string().optional(),
  chartType: z.string().optional(),
  essayType: z.string().optional(),
  topic: z.string().optional(),
  questionHash: z.string().optional(),
  keywords: z.array(z.string()).optional(),
  questionText: z.string().optional()
})

const GeneratePromptSchema = z.object({
  taskType: z.enum(['task1', 'task2']),
  selection: z.object({
    task1ChartType: z.string().optional(),
    task1Subtype: z.string().optional(),
    task2EssayType: z.string().optional(),
    task2Topic: z.string().optional()
  }).optional().default({}),
  excludePromptSummaries: z.array(ExcludePromptSchema).optional().default([])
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
    const config = await getEffectivePromptAiConfig(body.taskType === 'task1' ? 'task1_prompt' : 'task2_prompt')
    promptModel = config.model
    const question = await withAiOperation({
      userId: check.user.id, request, eligible: true, eligibleUntil: check.activation.expires_at
    }, () => generateWritingPromptWithAi(promptInput(body), { config }))
    await recordAiUsage({
      check, action: 'generate_prompt', inputCharacters: JSON.stringify(body).length, result: question, model: config.model
    })
    return json({ ok: true, question })
  } catch (error) {
    await recordAiUsage({
      check,
      action: 'generate_prompt',
      inputCharacters: JSON.stringify(body).length,
      result: null,
      error,
      model: promptModel
    })
    if (error instanceof AiConfigurationError) {
      return json({ error: 'ai_not_configured', missing: error.missing }, { status: 503 })
    }
    if (error instanceof AiProviderError) {
      return json(
        { error: error.code, message: error.message, providerStatus: error.status },
        { status: apiStatusForAiError(error) }
      )
    }
    return apiError(error, 'AI prompt generation failed.')
  }
}


function promptInput(body: z.infer<typeof GeneratePromptSchema>) {
  return {
    taskType: body.taskType,
    selection: {
      ...DefaultPromptSelection,
      task1ChartType: normalizeTask1ChartType(body.selection.task1ChartType),
      task1Subtype: normalizeTask1Subtype(body.selection.task1Subtype),
      task2EssayType: normalizeTask2EssayType(body.selection.task2EssayType),
      task2Topic: normalizeTask2Topic(body.selection.task2Topic)
    },
    excludePromptSummaries: body.excludePromptSummaries
  }
}

async function prepareMock(request: Request, userId: string, eligibleUntil: string, tasks: z.infer<typeof GeneratePromptSchema>[]) {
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
    return Promise.allSettled(tasks.map(async (body) => ({
      question: await generateWritingPromptWithAi(promptInput(body), { config: await configFor(body.taskType) })
    })))
  })
  return json({ results: results.map((result) => result.status === 'fulfilled' ? { question: result.value.question } : {
    message: result.reason instanceof AiProviderError ? result.reason.message : '题目生成失败，请稍后重试。'
  }) })
}
