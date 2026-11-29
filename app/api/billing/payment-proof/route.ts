import { createHash } from 'node:crypto'
import { z } from 'zod'
import { json } from '@/lib/http'
import { assertTrustedAdminMutationRequest } from '@/lib/admin/trusted-origin'
import { getCurrentSupabaseUser } from '@/lib/web-license/auth'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { findMembershipOrder, membershipOrderError, qrProofMaxBytes, requireMembershipTestScope } from '@/lib/billing/membership-orders'
import { billingErrorResponse } from '@/lib/billing/stripe'
import { inspectImageBytes } from '@/lib/uploaded-writing-task'

const metadataSchema = z.object({ order: z.string().uuid(), transactionId: z.string().trim().regex(/^[A-Za-z0-9_-]{6,120}$/) })

export async function POST(request: Request) {
  try {
    assertTrustedAdminMutationRequest(request)
    const user = await getCurrentSupabaseUser()
    if (!user) return json({ message: '请先登录。' }, { status: 401 })
    const scope = requireMembershipTestScope()
    const limit = await checkRateLimit(`billing-proof:${user.id}`, { maxRequests: 5, windowSeconds: 60 })
    if (!limit.allowed) return rateLimitResponse(limit)
    const length = Number(request.headers.get('content-length'))
    if (length > qrProofMaxBytes + 24_000) return json({ message: '凭证图片须小于 2.8 MB。' }, { status: 413 })
    const form = await request.formData().catch(() => null)
    const metadata = metadataSchema.safeParse({ order: form?.get('order'), transactionId: form?.get('transactionId') })
    const file = form?.get('image')
    if (!metadata.success || !(file instanceof File) || file.size > qrProofMaxBytes || file.size < 1) {
      return json({ message: '请提供交易编号和 2.8 MB 以内的凭证图片。' }, { status: 400 })
    }
    const service = createSupabaseServiceRoleClient()
    const order = await findMembershipOrder(service, user.id, metadata.data.order, scope)
    if (order.method !== 'qr') return json({ message: '找不到这笔扫码订单。' }, { status: 404 })
    const bytes = Buffer.from(await file.arrayBuffer())
    let mime: string
    try {
      mime = inspectImageBytes(bytes).mimeType
    } catch {
      return json({ message: '请上传 PNG、JPEG 或 WebP 图片。' }, { status: 400 })
    }
    const { error } = await service.rpc('membership_save_proof', {
      p_user: user.id, p_scope: scope, p_id: order.id, p_tx: metadata.data.transactionId,
      p_digest: createHash('sha256').update(bytes).digest('hex'), p_mime: mime, p_image: bytes.toString('base64'),
      p_allow_ocr: form?.get('allowOcr') === 'on'
    })
    if (error) throw membershipOrderError(error)
    return json({ success: true })
  } catch (error) { return billingErrorResponse(error) }
}
