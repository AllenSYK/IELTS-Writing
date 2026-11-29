import type { SupabaseClient } from '@supabase/supabase-js'
import { billingScope, membershipOrderScope, membershipTestPaymentsEnabled } from './config'
import { type MembershipOffer, type MembershipOrderSummary, type QrChannel, type QrOrder } from './membership-offers'
import { BillingError } from './stripe'

export type StoredMembershipOrder = MembershipOrderSummary & {
  user_id: string
  scope: string
  policy_id: string
  memo: string
  stripe_customer_id: string | null
  stripe_session_id: string | null
}

export const orderSummaryColumns = 'id,tier,amount_minor,currency,method,payment_state,paid_minor,refunded_minor,created_at,expires_at,starts_at,ends_at,qr_bonus_applied,qr_account_id'
export const qrProofMaxBytes = 2_800_000

export async function loadMembershipCatalog(service: SupabaseClient) {
  const { data, error } = await service.rpc('membership_catalog')
  if (error?.code === 'PGRST202' || error?.code === '42883') return []
  if (error) throw error
  return (data || []) as MembershipOffer[]
}

export function requireMembershipTestScope() {
  const scope = membershipOrderScope()
  if (!scope || !membershipTestPaymentsEnabled()) throw new BillingError('测试付款当前关闭。', 404)
  return scope
}

export async function loadQrChannels(service: SupabaseClient) {
  const scope = membershipOrderScope()
  if (!scope || !membershipTestPaymentsEnabled()) return []
  const { data, error } = await service.from('membership_qr_accounts').select('channel').eq('scope', scope).eq('active', true)
  if (error) throw error
  return (data || []).map(row => row.channel as QrChannel)
}

export async function loadQrOrder(service: SupabaseClient, order: StoredMembershipOrder): Promise<QrOrder> {
  if (!order.qr_account_id || !['pending', 'processing'].includes(order.payment_state) || Date.parse(order.expires_at) <= Date.now()) {
    throw new BillingError('此订单已结束，请在会员中心查看。', 409)
  }
  const { data, error } = await service.from('membership_qr_accounts')
    .select('channel,payee,image_mime,image_base64').eq('id', order.qr_account_id).eq('scope', order.scope).single()
  if (error) throw error
  return {
    id: order.id, amount: order.amount_minor, memo: order.memo, expiresAt: order.expires_at,
    payee: data.payee, channel: data.channel, image: `data:${data.image_mime};base64,${data.image_base64}`
  }
}

export async function findMembershipOrder(service: SupabaseClient, userId: string, orderId: string, scope: string) {
  const { data, error } = await service.from('membership_orders').select('*')
    .eq('id', orderId).eq('user_id', userId).eq('scope', scope).maybeSingle<StoredMembershipOrder>()
  if (error) throw error
  if (!data) throw new BillingError('找不到这笔订单。', 404)
  return data
}

export async function refreshMembershipInviteRewards(service: SupabaseClient, userId: string, scope: string) {
  const { error } = await service.rpc('membership_activate_invite_rewards', { p_user: userId, p_scope: scope })
  if (error) throw error
}

export async function settleMembershipInvites(service: SupabaseClient, userId: string, scope: string) {
  const { data, error } = await service.from('membership_invites').select('inviter_id').eq('invitee_id', userId).maybeSingle()
  if (error) throw error
  await refreshMembershipInviteRewards(service, userId, scope)
  if (data?.inviter_id) await refreshMembershipInviteRewards(service, data.inviter_id, scope)
}

export function membershipOrderError(error: { code?: string; message: string }) {
  switch (error.message) {
    case 'MEMBERSHIP_OFFER_CHANGED': return new BillingError('会员方案已更新，请刷新后确认新价格。', 409)
    case 'MEMBERSHIP_PLAN_UNAVAILABLE': return new BillingError('该档位当前未开放，请刷新后查看。', 409)
    case 'MEMBERSHIP_CHANNEL_UNAVAILABLE': return new BillingError('该付款方式当前未开放。', 409)
    case 'MEMBERSHIP_ORDER_CONFLICT': return new BillingError('付款选项已变化，请重新提交。', 409)
    case 'MEMBERSHIP_ORDER_EXPIRED': return new BillingError('订单已过期或结束。如已付款，请联系支持。', 409)
    case 'MEMBERSHIP_PAYMENT_MISMATCH': return new BillingError('流水与订单不符，请核对到账记录。', 409)
    case 'MEMBERSHIP_UNAVAILABLE': return new BillingError('账号当前无法购买会员。', 403)
    default:
      if (error.code === '23505') return new BillingError('交易编号或流水编号已使用。', 409)
      if (error.code === 'P0002' || error.code === 'PGRST116') return new BillingError('找不到这笔订单。', 404)
      return error
  }
}

export async function hasRenewingLegacySubscription(service: SupabaseClient, userId: string) {
  const scope = billingScope()
  if (!scope) return false
  const { data, error } = await service.from('stripe_billing_subscriptions').select('stripe_subscription_id')
    .eq('user_id', userId).eq('stripe_account_id', scope.account).eq('livemode', scope.livemode)
    .in('status', ['active', 'trialing', 'past_due', 'unpaid', 'incomplete', 'paused'])
    .eq('cancel_at_period_end', false).limit(1)
  if (error) throw error
  return Boolean(data?.length)
}
