import { recognizePaymentReceipt } from '@/lib/billing/receipt-ocr'
import { AiProviderError, apiStatusForAiError } from '@/lib/ai-provider'
import { json } from '@/lib/http'
import { inspectImageBytes, UploadMaxBytes } from '@/lib/uploaded-writing-task'
import { adminApiError, requireAdminService } from '@/lib/web-license/admin-api'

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

  try {
    return json({ success: true, ...await recognizePaymentReceipt(admin.user.id, request, bytes, mimeType) })
  } catch (error) {
    const status = error instanceof AiProviderError ? apiStatusForAiError(error) : 502
    return json({ success: false, message: '暂时无法识别付款凭证。' }, { status })
  }
}
