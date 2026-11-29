import { z } from 'zod'
import { withAiOperation } from '@/lib/ai-gateway'
import { AiResponseError, createAiRequestId, executeAI, getEffectiveAiConfig } from '@/lib/ai-provider'

const ReceiptSchema = z.object({
  reference: z.string().trim().max(120).nullable(),
  amount: z.string().regex(/^\d{1,12}(\.\d{1,6})?$/).nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/).nullable(),
  date: z.string().date().nullable(),
  time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable(),
  memo: z.string().trim().max(120).nullable()
})

export async function recognizePaymentReceipt(userId: string, request: Request, bytes: Buffer, mimeType: string) {
  const requestId = createAiRequestId('parse')
  const feature = 'payment_receipt_ocr'
  const config = await getEffectiveAiConfig({ slot: 'visionModel', feature, requiredManaged: true })
  const receipt = await withAiOperation({ userId, request, feature, operations: true, operationId: requestId }, () =>
    executeAI(config, [{ role: 'user', content: [
      { type: 'text', text: 'Transcribe only the visibly printed payment reference, decimal amount as a string, ISO currency, YYYY-MM-DD date, visible local time (HH:MM or HH:MM:SS), and payment memo. Use null if unreadable. Never infer payment status or transcribe card or bank account numbers. Return a JSON object with keys reference, amount, currency, date, time, memo.' },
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
  return { receipt, requestId }
}
