import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { json } from '@/lib/http'
import { requireAdminService } from '@/lib/web-license/admin-api'
import { billingErrorResponse, BillingError } from '@/lib/billing/stripe'
import { membershipOrderError, requireMembershipTestScope, settleMembershipInvites } from '@/lib/billing/membership-orders'
import { qrChannels } from '@/lib/billing/membership-offers'
import { inspectImageBytes } from '@/lib/uploaded-writing-task'
import { recognizePaymentReceipt } from '@/lib/billing/receipt-ocr'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

export const maxDuration = 60

const id = z.string().uuid()
const channel = z.enum(qrChannels)
const reference = z.string().trim().min(3).max(120)
const amount = z.number().int().min(0).max(99_999_999)
const credentials = z.object({ orderId: id, statementReference: reference, confirmed: z.literal(true) })
const inputSchema = z.discriminatedUnion('action', [
  credentials.extend({
    action: z.literal('confirm'), channel, account: reference, memo: z.string().max(80),
    transactionId: z.string().regex(/^[A-Za-z0-9_-]{6,120}$/), amountMinor: amount, feeMinor: amount,
    currency: z.literal('cny'), paidAt: z.string().datetime({ offset: true })
  }).strict(),
  credentials.extend({ action: z.literal('refund'), refundedMinor: amount }).strict(),
  z.object({ action: z.literal('ocr'), orderId: id }).strict(),
  z.object({ action: z.literal('settings'), wallet: id.nullable(), cap: z.number().int().min(0).max(100) }).strict(),
  z.object({ action: z.literal('disable'), channel }).strict()
])

async function requireQrOrder(service: SupabaseClient, scope: string, orderId: string) {
  const { data, error } = await service.from('membership_orders').select('id,user_id').eq('id', orderId)
    .eq('scope', scope).eq('method', 'qr').maybeSingle()
  if (error) throw error
  if (!data) throw new BillingError('找不到这笔扫码订单。', 404)
  return data
}

async function receiptBytes(service: SupabaseClient, orderId: string) {
  const { data, error } = await service.from('membership_payment_proofs').select('mime,bytes,allow_ocr')
    .eq('order_id', orderId).gt('delete_after', new Date().toISOString()).maybeSingle()
  if (error) throw error
  if (!data?.bytes || !/^\\x[0-9a-f]+$/.test(data.bytes)) throw new BillingError('凭证已过期或未上传。', 404)
  return { bytes: Buffer.from(data.bytes.slice(2), 'hex'), mime: data.mime as string, allowOcr: Boolean(data.allow_ocr) }
}

export async function GET(request: Request) {
  try {
    const { service } = await requireAdminService(request)
    const scope = requireMembershipTestScope()
    const params = new URL(request.url).searchParams
    if (params.has('proof')) {
      const order = id.safeParse(params.get('proof'))
      if (!order.success) throw new BillingError('订单编号无效。', 400)
      await requireQrOrder(service, scope, order.data)
      const { bytes, mime } = await receiptBytes(service, order.data)
      return new Response(new Uint8Array(bytes), { headers: {
        'Content-Type': mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline; filename="payment-proof"'
      } })
    }

    const page = z.coerce.number().int().min(1).max(10000).safeParse(params.get('page') || 1)
    const state = z.enum(['processing', 'paid', 'refunded', 'disputed', 'charged_back', 'all']).safeParse(params.get('state') || 'processing')
    if (!page.success || !state.success) throw new BillingError('订单筛选无效。', 400)
    const offset = (page.data - 1) * 20
    const purge = await service.rpc('membership_purge_proofs')
    if (purge.error) throw purge.error
    let query = service.from('membership_orders').select(
      'id,user_id,tier,policy_id,method,payment_method,payment_state,amount_minor,paid_minor,currency,memo,created_at,expires_at,paid_at,transaction_id,refunded_minor,settlement_minor,settlement_fee_minor,settlement_currency,conversion_fee_minor,exchange_rate,settlement_reference,starts_at,ends_at,qr_bonus_applied,membership_qr_accounts(channel,payee,account_reference),membership_payment_proofs(transaction_id,submitted_at,delete_after,allow_ocr,deleted_at)'
    ).eq('scope', scope)
    if (state.data !== 'all') query = query.eq('payment_state', state.data)
    const [orders, accounts, settings, wallets] = await Promise.all([
      query.order('created_at', { ascending: false }).order('id').range(offset, offset + 20),
      service.from('membership_qr_accounts').select('id,payee,account_reference,channel').eq('scope', scope).eq('active', true),
      service.from('membership_payment_settings').select('marketing_wallet_id,referral_cap').eq('scope', scope).maybeSingle(),
      service.from('ai_quota_marketing_wallets').select('id,budget_cny,committed_cny').limit(100)
    ])
    for (const result of [orders, accounts, settings, wallets]) if (result.error) throw result.error
    return json({ orders: orders.data?.slice(0, 20), hasMore: (orders.data?.length ?? 0) > 20, accounts: accounts.data, settings: settings.data, wallets: wallets.data })
  } catch (error) { return billingErrorResponse(error) }
}

export async function POST(request: Request) {
  try {
    const { service, user } = await requireAdminService(request)
    const scope = requireMembershipTestScope()
    if (request.headers.get('content-type')?.includes('multipart/form-data')) {
      if (Number(request.headers.get('content-length')) > 325_000) throw new BillingError('二维码图片须小于 300 KB。', 413)
      const form = await request.formData()
      const image = form.get('image')
      const fields = z.object({ channel, account: reference, payee: z.string().trim().min(2).max(120), confirmed: z.literal('on') })
        .safeParse(Object.fromEntries(form))
      if (!fields.success || !(image instanceof File) || image.size > 300_000) throw new BillingError('请填写测试商户收款资料及二维码。', 400)
      const bytes = Buffer.from(await image.arrayBuffer())
      let mime: string
      try { mime = inspectImageBytes(bytes).mimeType } catch { throw new BillingError('请上传 PNG、JPEG 或 WebP 二维码。', 400) }
      const { error } = await service.rpc('membership_save_qr_account', {
        p_actor: user.id, p_scope: scope, p_channel: fields.data.channel,
        p_config: { ...fields.data, image: bytes.toString('base64'), mime }
      })
      if (error) throw membershipOrderError(error)
      return json({ success: true })
    }

    const parsed = inputSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) throw new BillingError('请核对完整的流水资料和确认选项。', 400)
    const input = parsed.data
    if (input.action === 'disable') {
      const { error } = await service.rpc('membership_save_qr_account', {
        p_actor: user.id, p_scope: scope, p_channel: input.channel, p_config: null
      })
      if (error) throw membershipOrderError(error)
    } else if (input.action === 'settings') {
      const { error } = await service.rpc('membership_set_marketing', {
        p_actor: user.id, p_scope: scope, p_wallet: input.wallet, p_cap: input.cap
      })
      if (error) throw membershipOrderError(error)
    } else {
      const order = await requireQrOrder(service, scope, input.orderId)
      if (input.action === 'ocr') {
        const limit = await checkRateLimit(`membership-receipt-ocr:${user.id}`, { maxRequests: 8, windowSeconds: 60 })
        if (!limit.allowed) return rateLimitResponse(limit)
        const receipt = await receiptBytes(service, order.id)
        if (!receipt.allowOcr) throw new BillingError('用户未授权图片识别，可直接核对实际流水。', 403)
        return json({ success: true, ...await recognizePaymentReceipt(user.id, request, receipt.bytes, receipt.mime) })
      }
      const { error } = await service.rpc('membership_verify_qr', {
        p_actor: user.id, p_scope: scope, p_id: order.id, p_action: input.action, p_fact: input
      })
      if (error) throw membershipOrderError(error)
      if (input.action === 'confirm' && order.user_id) await settleMembershipInvites(service, order.user_id, scope)
    }
    return json({ success: true })
  } catch (error) { return billingErrorResponse(error) }
}
