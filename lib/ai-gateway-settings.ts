import { z } from 'zod'
import { AiApiKeyInputSchema } from '@/lib/ai-model-settings'

export const AI_FEATURES = {
  essay_grading: '作文批改与批注',
  task1_prompt: 'Task 1 出题',
  task2_prompt: 'Task 2 出题',
  writing_image_ocr: '题目图片识别',
  writing_image_ocr_fallback: '题目图片识别备用',
  essay_example: '高分范文',
  essay_rewrite: '作文改写',
  targeted_practice: '专项训练生成',
  practice_feedback: '专项训练反馈',
  ability_evidence: '能力证据提取',
  payment_receipt_ocr: '付款凭证识别',
  past_paper_image: '真题图片分析',
  past_paper_text: '真题文本分析',
  past_paper_classification: '真题分类',
  recalled_exam: '回忆真题提取',
  model_connection_test: '后台连接测试'
} as const
export type AiFeature = keyof typeof AI_FEATURES
export const BindableAiFeatures = Object.keys(AI_FEATURES).filter(
  (feature): feature is Exclude<AiFeature, 'model_connection_test'> => feature !== 'model_connection_test'
)

export const AiPriceSchema = z.string().trim().regex(/^\d{1,12}(\.\d{1,10})?$/, '请输入非负人民币金额，最多十位小数')
export const AiModelDefinitionSchema = z.object({
  displayName: z.string().trim().min(1).max(120),
  provider: z.string().trim().min(1).max(80).transform((value) => value.toLowerCase()),
  endpoint: z.string().trim().url().max(500),
  model: z.string().trim().min(1).max(160),
  enabled: z.boolean(),
  inputPrice: AiPriceSchema,
  outputPrice: AiPriceSchema,
  maxOutputTokens: z.number().int().min(1).max(200_000),
  maxInputTokens: z.number().int().min(1).max(10_000_000),
  timeoutMs: z.number().int().min(100).max(240_000),
  maxRetries: z.number().int().min(0).max(3),
  streamUsage: z.boolean(),
  jsonMode: z.boolean(),
  outputParameter: z.enum(['max_tokens', 'max_completion_tokens']),
  thinking: z.enum(['provider_default', 'disabled', 'enabled'])
})
export const AiConnectionDefinitionSchema = AiModelDefinitionSchema.omit({ inputPrice: true, outputPrice: true })
export type AiConnectionDefinition = z.infer<typeof AiConnectionDefinitionSchema>
export type AiModelDefinition = z.infer<typeof AiModelDefinitionSchema>
export type AiModelVersion = AiModelDefinition & {
  versionId: string
  modelId: string
  version: number
  effectiveAt: string | null
  cancelledAt: string | null
  keyConfigured: boolean
}
export type AiModelBinding = {
  id: string
  feature: AiFeature
  modelId: string
  effectiveAt: string
  cancelledAt: string | null
}

export type AiReconciliationItem = {
  callId: string
  operationId: string
  operationTotalCny: string | null
  feature: AiFeature
  provider: string
  model: string
  providerRequestId: string | null
  inputTokens: number | null
  outputTokens: number | null
  reservedCny: string | null
  inputCny: string | null
  outputCny: string | null
  totalCny: string | null
  vendorBilledCny: string | null
  costOwner: 'member' | 'operations'
  status: string
  reconciliation: string
  retry: number
  overdue: boolean
  priceVersionId: string | null
  startedAt: string
}
export type AiAdminSnapshot = { models: AiModelVersion[]; bindings: AiModelBinding[]; calls: AiReconciliationItem[] }

const AiAmountSchema = z.string().trim().regex(/^\d{1,12}(\.\d{1,16})?$/)
const effectiveAt = z.string().datetime({ offset: true }).optional()
const versionId = z.string().uuid()
const feature = z.custom<Exclude<AiFeature, 'model_connection_test'>>(
  (value) => typeof value === 'string' && BindableAiFeatures.some((item) => item === value)
)
export const AiModelChangeSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('draft'), modelId: versionId.optional(), expectedVersionId: versionId.optional(),
    model: AiModelDefinitionSchema, apiKey: AiApiKeyInputSchema.optional()
  }),
  z.object({ action: z.literal('publish'), versionId, effectiveAt }),
  z.object({ action: z.literal('rollback'), versionId, effectiveAt }),
  z.object({ action: z.literal('bind'), feature, modelId: versionId, expectedBindingId: versionId.optional(), effectiveAt }),
  z.object({ action: z.literal('cancel_binding'), bindingId: versionId }),
  z.object({ action: z.literal('cancel_publication'), versionId }),
  z.object({ action: z.literal('test'), versionId, vision: z.boolean(), streaming: z.boolean() }),
  z.object({
    action: z.literal('reconcile'), callId: versionId, providerRequestId: z.string().trim().min(1).max(256),
    evidence: z.string().trim().regex(/^[a-zA-Z0-9_.:/-]{1,180}$/, '请输入账单或官方用量记录编号'), inputTokens: z.number().int().min(0).max(100_000_000),
    outputTokens: z.number().int().min(0).max(100_000_000),
    additionalCny: AiAmountSchema, vendorBilledCny: AiAmountSchema,
    inputPrice: AiPriceSchema.optional(), outputPrice: AiPriceSchema.optional()
  })
])
