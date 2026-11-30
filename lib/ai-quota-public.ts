export const quotaWindows = [
  ['five', '5 小时'], ['daily', '24 小时'], ['weekly', '7 天'], ['period', '会员周期']
] as const

export type QuotaWindow = typeof quotaWindows[number][0]
export type MemberQuota =
  | { state: 'legacy' | 'inactive' }
  | { state: 'legacy_unlimited'; periodEndsAt: string }
  | { state: 'metered'; windows: Record<QuotaWindow, { usedPercent: number; recoversAt: string | null }>; periodEndsAt: string }
