import { z } from 'zod'
import { withAiOperation } from '@/lib/ai-gateway'
import { getLearningTransferRestriction } from '@/lib/privacy-consents-server'
import {
  AiConfigurationError,
  AiProviderError,
  apiStatusForAiError,
  getEffectiveGradingAiConfig
} from '@/lib/ai-provider'
import { evaluateEssayWithAi, planEssayGrading } from '@/lib/ielts-evaluation'
import { issueWritingAssessment } from '@/lib/writing-assessment-server'
import { beginWritingSubmissions, releaseWritingSubmissions } from '@/lib/writing-submission-server'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service'
import { recordAiUsage } from '@/lib/ai-usage'
import { apiError, json } from '@/lib/http'
import { EssayEvaluationInputSchema, type EssayEvaluationInput } from '@/lib/ielts-evaluation'
import { requireActiveWebLicense } from '@/lib/web-license/auth'
import { createAiRequestId } from '@/lib/ai-provider'
import { logGradingStage, measureGradingStage } from '@/lib/grading-performance'

export const maxDuration = 300

const MockEvaluationSchema = z.object({
  tasks: z.tuple([
    EssayEvaluationInputSchema.extend({ taskType: z.literal('task1') }),
    EssayEvaluationInputSchema.extend({ taskType: z.literal('task2') })
  ])
})

export async function POST(request: Request) {
  const routeStartedAt = performance.now()
  const requestId = createAiRequestId('eval')
  const check = await requireActiveWebLicense()
  if (!check.ok) {
    return json(
      {
        success: false,
        code: check.code === 'NOT_AUTHENTICATED' ? 'NOT_AUTHENTICATED' : 'LICENSE_REQUIRED',
        message: check.code === 'NOT_AUTHENTICATED' ? '请先登录后再使用批改功能' : '请先在会员中心开通会员后再使用批改功能'
      },
      { status: check.status === 401 ? 401 : 403 }
    )
  }

  const restriction = await getLearningTransferRestriction(check.user.id)
  if (restriction) return restriction

  let body: EssayEvaluationInput
  try {
    const input: unknown = await request.json()
    if (typeof input === 'object' && input !== null && 'tasks' in input) {
      const { tasks } = MockEvaluationSchema.parse(input)
      return await evaluateMock(request, check, requestId, tasks)
    }
    body = EssayEvaluationInputSchema.parse(input)
  } catch (error) {
    return apiError(error, 'AI evaluation failed.')
  }

  let gradingModel: string | null = null
  let attemptId: string | null = null
  const service = createSupabaseServiceRoleClient()
  try {
    const [submission] = await beginWritingSubmissions(service, check.user.id, [body])
    attemptId = submission.attemptId
    if (submission.evaluation) return json({ ...submission.evaluation, protected: true, attemptId })
    if (submission.busy) {
      return json({ error: 'ai_operation_busy', message: '该作文正在批改，请稍后重试。', attemptId }, { status: 409 })
    }
    body = submission.input
    try {
      const config = await getEffectiveGradingAiConfig()
      gradingModel = config.model
      const evaluation = await withAiOperation({ userId: check.user.id, request, eligible: true, eligibleUntil: check.activation.expires_at, operationId: requestId }, () => evaluateEssayWithAi(body, {
        requestId,
        cacheScope: check.user.id,
        config
      }))
      await measureGradingStage({
        requestId,
        model: evaluation.model || 'unknown',
        stage: 'usage-record-storage',
        run: () => recordAiUsage({
          check,
          action: 'evaluate',
          inputCharacters: `${body.prompt || ''}\n${body.essay}`.length,
          result: evaluation,
          model: evaluation.model
        })
      })
      logGradingStage({
        requestId,
        model: evaluation.model || 'unknown',
        stage: 'request-total',
        durationMs: Math.round(performance.now() - routeStartedAt),
        attempt: 1,
        success: true
      })
      return json({
        ...(body.phase === 'quick' ? evaluation : await issueWritingAssessment(check.user.id, body, evaluation, submission.lease)),
        protected: true, attemptId
      })
    } finally {
      await releaseWritingSubmissions(service, [submission])
    }
  } catch (error) {
    await measureGradingStage({
      requestId,
      model: gradingModel || 'unknown',
      stage: 'usage-record-storage',
      run: () => recordAiUsage({
        check,
        action: 'evaluate',
        inputCharacters: `${body.prompt || ''}\n${body.essay}`.length,
        result: null,
        error,
        model: gradingModel
      })
    })
    logGradingStage({
      requestId,
      model: gradingModel || 'unknown',
      stage: 'request-total',
      durationMs: Math.round(performance.now() - routeStartedAt),
      attempt: 1,
      success: false
    })
    if (error instanceof AiConfigurationError) {
      const apiKeyMissing = error.missing.includes('AI_API_KEY')
      return json(
        {
          error: apiKeyMissing ? 'AI_KEY_MISSING' : 'ai_model_or_endpoint_invalid',
          message: apiKeyMissing
            ? '请联系管理员在管理端配置 API 密钥。'
            : '模型名称或 API Base URL 不正确。',
          requestId,
          attemptId,
          missing: error.missing
        },
        { status: 503 }
      )
    }
    if (error instanceof AiProviderError) {
      return json(
        {
          error: error.code,
          message: error.message,
          requestId,
          attemptId,
          providerStatus: error.status
        },
        { status: error.status === 422 ? 422 : apiStatusForAiError(error) }
      )
    }
    return json({ error: 'ai_evaluation_failed', message: '批改服务暂时无法完成请求。', requestId, attemptId }, { status: 500 })
  }
}


async function evaluateMock(
  request: Request,
  check: Extract<Awaited<ReturnType<typeof requireActiveWebLicense>>, { ok: true }>,
  requestId: string,
  tasks: [EssayEvaluationInput, EssayEvaluationInput]
) {
  const service = createSupabaseServiceRoleClient()
  let submissions: Awaited<ReturnType<typeof beginWritingSubmissions>> = []
  try {
    submissions = await beginWritingSubmissions(service, check.user.id, tasks)
    const pending = submissions.filter(item => !item.evaluation && !item.busy)
    let evaluations: PromiseSettledResult<unknown>[] = []
    if (pending.length) {
      const config = await getEffectiveGradingAiConfig()
      evaluations = await withAiOperation({
        userId: check.user.id, request, eligible: true, eligibleUntil: check.activation.expires_at,
        operationId: requestId, kind: 'mock_grading'
      }, async () => {
        planEssayGrading(config, pending.map(item => item.input))
        return Promise.allSettled(pending.map(async (item) => {
          const { input, lease } = item
          const evaluation = await evaluateEssayWithAi(input, {
            config, cacheScope: check.user.id, requestId: `${requestId}-${input.taskType}`
          })
          return input.phase === 'quick' ? evaluation : issueWritingAssessment(check.user.id, input, evaluation, lease)
        }))
      })
    }
    const results = submissions.map(item => {
      if (item.evaluation) return { evaluation: item.evaluation, attemptId: item.attemptId }
      if (item.busy) return { message: '该作文正在批改，请稍后重试。', attemptId: item.attemptId }
      const result = evaluations[pending.indexOf(item)]
      return result.status === 'fulfilled' ? { evaluation: result.value, attemptId: item.attemptId } : {
        message: result.reason instanceof AiProviderError ? result.reason.message : '批改暂时失败，请稍后重试。',
        attemptId: item.attemptId
      }
    })
    const failed = evaluations.find(result => result.status === 'rejected')
    if (results.every(result => !result.evaluation) && failed?.reason instanceof AiProviderError) {
      throw failed.reason
    }
    return json({ results })
  } catch (error) {
    const attemptIds = submissions.map(item => item.attemptId)
    const priorReport = submissions.some(item => item.evaluation)
    if (priorReport) return json({ results: submissions.map(item => item.evaluation
      ? { evaluation: item.evaluation, attemptId: item.attemptId }
      : { message: '批改暂时失败，请稍后重试。', attemptId: item.attemptId }) })
    if (error instanceof AiProviderError) {
      return json({ error: error.code, message: error.message, requestId, attemptIds },
        { status: error.status === 422 ? 422 : apiStatusForAiError(error) })
    }
    return json({ error: 'ai_evaluation_failed', message: '模考批改暂时无法完成。', requestId, attemptIds }, { status: 503 })
  } finally {
    await releaseWritingSubmissions(service, submissions)
  }
}
