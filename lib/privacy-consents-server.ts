import { json } from '@/lib/http'
import { PrivacyAgreementVersion, TermsAgreementVersion } from '@/lib/legal-agreements'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'

export async function loadPrivacyConsents(userId: string) {
  const service = createSupabaseServiceRoleClient()
  const [explicit, agreements] = await Promise.all([
    service.from('privacy_consents')
      .select('consent_type, policy_version, consent_status, consented_at, withdrawn_at, created_at')
      .eq('user_id', userId).order('created_at', { ascending: false }),
    service.from('user_agreements').select('agreement_type, agreement_version, accepted_at')
      .eq('user_id', userId).in('agreement_version', [PrivacyAgreementVersion, TermsAgreementVersion])
  ])
  // Older deployments can store consent in user_agreements alone.
  const missingExplicitTable = explicit.error && ['42P01', 'PGRST205'].includes(explicit.error.code)
  if ((explicit.error && !missingExplicitTable) || agreements.error) throw new Error('用户授权状态暂时无法读取。')

  const consents = (explicit.data ?? []).map((row) => ({
    consentType: row.consent_type as string,
    policyVersion: row.policy_version as string,
    consentStatus: row.consent_status as string,
    consentedAt: row.consented_at as string | null,
    withdrawnAt: row.withdrawn_at as string | null
  }))
  for (const agreement of agreements.data ?? []) {
    const types = agreement.agreement_type === 'privacy'
      ? ['privacy_policy', 'cross_border_transfer']
      : ['terms']
    for (const consentType of types) {
      if (consents.some((consent) => consent.consentType === consentType)) continue
      consents.push({
        consentType,
        policyVersion: agreement.agreement_version,
        consentStatus: 'granted',
        consentedAt: agreement.accepted_at,
        withdrawnAt: null
      })
    }
  }
  return consents
}

export async function getLearningTransferRestriction(userId: string) {
  try {
    const consents = await loadPrivacyConsents(userId)
    if (consents.find((consent) => consent.consentType === 'cross_border_transfer')?.consentStatus === 'granted') return null
    return json({
      success: false, code: 'TRANSFER_CONSENT_REQUIRED',
      message: '此功能需要跨境传输同意，请前往「账号设置 → 隐私与学习数据」查看或重新授权。'
    }, { status: 403 })
  } catch {
    return json({ success: false, code: 'CONSENT_UNAVAILABLE', message: '暂时无法核验隐私授权，请稍后重试。' }, { status: 503 })
  }
}
