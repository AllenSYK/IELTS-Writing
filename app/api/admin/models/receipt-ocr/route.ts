import { z } from 'zod'
import { withAiOperation } from '@/lib/ai-gateway'
import { AiProviderError, AiResponseError, apiStatusForAiError, createAiRequestId, executeAI, getEffectiveAiConfig } from '@/lib/ai-provider'
import { json } from '@/lib/http'
import { inspectImageBytes, UploadMaxBytes } from '@/lib/uploaded-writing-task'
import { adminApiError, requireAdminService } from '@/lib/web-license/admin-api'

const ReceiptSchema = z.object({
  reference: z.string().trim().max(120).nullable(),
  amount: z.string().regex(/^\d{1,12}(\.\d{1,6})?$/).nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/).nullable(),
  date: z.string().date().nullable()
})

export const maxDuration = 60

export async function POST(request: Request) {
  let admin
  try {
    admin = await requireAdminService(request)
  } catch (error) {
    return adminApiError(error, '无法确认管理员权限。')
  }
  const file = (await request.formData().catch(() => null))?.get('image')
  if (!(file instanceof File) || file.size > UploadMaxBytes) {
    return json({ success: false, message: '请上传 10 MB 以内的凭证图片。' }, { status: 400 })
  }
  const bytes = Buffer.from(await file.arrayBuffer())
  let mimeType: string
  try {
    mimeType = inspectImageBytes(bytes).mimeType
  } catch {
    return json({ success: false, message: '图片格式或尺寸不受支持。' }, { status: 400 })
  }

  const requestId = createAiRequestId('parse')
  const feature = 'payment_receipt_ocr'
  try {
    const config = await getEffectiveAiConfig({ slot: 'visionModel', feature, requiredManaged: true })
    const receipt = await withAiOperation({ userId: admin.user.id, request, feature, operations: true, operationId: requestId }, () =>
      executeAI(config, [{ role: 'user', content: [
        { type: 'text', text: 'Transcribe only the visibly printed payment reference, decimal amount as a string, ISO currency and YYYY-MM-DD date. Use null if unreadable. Never infer payment status or transcribe card or bank account numbers. Return a JSON object with keys reference, amount, currency, date.' },
        { type: 'image_url', image_url: { url: `data:${mimeType};base64,${bytes.toString('base64')}` } }
      ] }], {
        requestId, stage: 'payment-receipt-ocr', maxTokens: 250, timeoutMs: 40_000, stream: false, responseFormat: { type: 'json_object' },
        validate(value) {
          const parsed = ReceiptSchema.safeParse(value)
          if (!parsed.success) throw new AiResponseError('付款凭证识别输出未通过校验。', 'ai_response_validation_failed')
          const receipt = parsed.data
          const numericReference = receipt.reference?.replace(/[ -]/g, '')
          return { ...receipt, reference: numericReference && /^\d{12,19}$/.test(numericReference) ? null : receipt.reference }
        }
      }))
    return json({ success: true, receipt, requestId })
  } catch (error) {
    const status = error instanceof AiProviderError ? apiStatusForAiError(error) : 502
    return json({ success: false, message: '暂时无法识别付款凭证。', requestId }, { status })
  }
}
