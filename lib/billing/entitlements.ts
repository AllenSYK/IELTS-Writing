import type { SupabaseClient } from '@supabase/supabase-js'
import type { WebLicenseAccessSnapshot } from '@/lib/web-license/access'

export type MembershipEntitlement = {
  id: string
  user_id: string
  source: 'admin' | 'migration'
  grant_kind?: 'manual' | 'gift' | null
  plan: string
  starts_at: string
  expires_at: string
  status: 'active' | 'revoked'
  duration_days: number | null
  reason: string
  created_at: string
  last_used_at: string | null
}

export const ENTITLEMENT_COLUMNS = 'id, user_id, source, grant_kind, plan, starts_at, expires_at, status, duration_days, reason, created_at, last_used_at'

export async function loadMembershipEntitlements(service: SupabaseClient, userIds: string[]) {
  if (!userIds.length) return [] as MembershipEntitlement[]
  const rows: MembershipEntitlement[] = []
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await service.from('membership_entitlements').select(ENTITLEMENT_COLUMNS)
      .in('user_id', userIds).order('id').range(offset, offset + 499)
    if (error) throw error
    rows.push(...(data || []) as MembershipEntitlement[])
    if (!data || data.length < 500) return rows
  }
}

export function withMembershipEntitlements(snapshot: WebLicenseAccessSnapshot, rows: MembershipEntitlement[], now = Date.now()): WebLicenseAccessSnapshot {
  if (!snapshot.profile || snapshot.profile.role === 'admin' || snapshot.profile.license_status === 'suspended') return snapshot
  const entitlement = rows.filter((row) => row.user_id === snapshot.profile!.id && row.status === 'active'
    && Date.parse(row.starts_at) <= now && Date.parse(row.expires_at) > now)
    .sort((a, b) => Date.parse(b.expires_at) - Date.parse(a.expires_at))[0]
  if (!entitlement) return snapshot
  return {
    profile: { ...snapshot.profile, license_status: 'active', license_expires_at: entitlement.expires_at },
    activation: {
      source: entitlement.grant_kind === 'gift' ? 'gift_grant' : entitlement.source === 'admin' ? 'admin_grant' : 'membership_migration',
      id: entitlement.id, license_id: entitlement.id, user_id: entitlement.user_id,
      email: snapshot.profile.email || snapshot.profile.phone || entitlement.user_id,
      activated_at: entitlement.starts_at, expires_at: entitlement.expires_at,
      status: 'active', last_used_at: entitlement.last_used_at
    },
    license: { id: entitlement.id, plan: entitlement.plan, status: 'active', expires_at: entitlement.expires_at }
  }
}
