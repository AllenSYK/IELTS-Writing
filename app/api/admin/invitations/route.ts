import { z } from 'zod'
import { json } from '@/lib/http'
import { membershipOrderScope } from '@/lib/billing/config'
import { adminApiError, requireAdminService } from '@/lib/web-license/admin-api'

export async function GET(request: Request) {
  try {
    const { service } = await requireAdminService()
    const parsed = z.coerce.number().int().min(1).max(10000).safeParse(new URL(request.url).searchParams.get('page') ?? '1')
    if (!parsed.success) return json({ message: '页码无效。' }, { status: 400 })
    const scope = membershipOrderScope()
    if (!scope) return json({ message: '当前环境未配置会员订单范围。' }, { status: 503 })
    const offset = (parsed.data - 1) * 25
    const [relation, settings] = await Promise.all([
      service.from('membership_invites').select('invitee_id,inviter_id,created_at')
        .order('created_at', { ascending: false }).order('invitee_id').range(offset, offset + 25),
      service.from('membership_payment_settings').select('marketing_wallet_id,referral_cap')
        .eq('scope', scope).maybeSingle()
    ])
    if (relation.error || settings.error) throw relation.error ?? settings.error
    const invites = (relation.data ?? []).slice(0, 25)
    const rewardList = invites.length ? await service.from('membership_invite_rewards')
      .select('invitee_id,recipient_id,award_key,trigger_order_id,created_at').eq('scope', scope)
      .in('invitee_id', invites.map(({ invitee_id }) => invitee_id)) : { data: [], error: null }
    if (rewardList.error) throw rewardList.error
    const rewards = rewardList.data ?? []
    const [awardList, wallet] = await Promise.all([
      rewards.length ? service.from('ai_quota_referrals')
        .select('award_key,amount_cny,starts_at,ends_at,revoked_at').in('award_key', rewards.map(({ award_key }) => award_key))
        : { data: [], error: null },
      settings.data?.marketing_wallet_id ? service.from('ai_quota_marketing_wallets').select('budget_cny,committed_cny')
        .eq('id', settings.data.marketing_wallet_id).maybeSingle() : { data: null, error: null }
    ])
    if (awardList.error || wallet.error) throw awardList.error ?? wallet.error
    const awards = new Map(awardList.data?.map((award) => [award.award_key, award]))
    return json({
      invites,
      rewards: rewards.map((row) => ({ ...row, award: awards.get(row.award_key) ?? null })),
      wallet: wallet.data, cap: settings.data?.referral_cap ?? null, hasMore: (relation.data?.length ?? 0) > 25
    })
  } catch (error) { return adminApiError(error, '无法读取邀请记录。') }
}
