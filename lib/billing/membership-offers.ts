export const membershipTiers = ['pro', 'max', 'ultra'] as const
export type MembershipTier = typeof membershipTiers[number]
export const membershipNames = { pro: 'Pro', max: 'Max', ultra: 'Ultra' } as const
export const qrChannels = ['wechat_pay', 'alipay'] as const
export type QrChannel = typeof qrChannels[number]
export const qrChannelNames = { wechat_pay: '微信支付', alipay: '支付宝' } as const

export type MembershipOffer = {
  tier: MembershipTier
  policy_id: string
  amount_minor: number
  qr_bonus_percent: number
}

export type MembershipOrderSummary = {
  id: string
  tier: MembershipTier
  amount_minor: number
  currency: string
  method: 'stripe' | 'qr'
  payment_state: 'pending' | 'processing' | 'failed' | 'paid' | 'refunded' | 'disputed' | 'charged_back'
  refunded_minor: number
  paid_minor: number | null
  created_at: string
  expires_at: string
  starts_at: string | null
  ends_at: string | null
  qr_bonus_applied: boolean
  qr_account_id: string | null
}

export type QrOrder = {
  id: string
  amount: number
  memo: string
  expiresAt: string
  payee: string
  channel: QrChannel
  image: string
}

export const cnyAmount = (minor: number) => new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(minor / 100)
export const membershipDate = (date: string | null) => date
  ? new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(date))
  : '—'
