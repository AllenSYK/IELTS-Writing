import { redirect } from 'next/navigation'
import { getCurrentSupabaseUser } from '@/lib/web-license/auth'
import { MembershipCenter } from '@/components/billing/MembershipCenter'
import { loadWebLicenseAccessSnapshot } from '@/lib/web-license/access'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service'
import { membershipSummary } from '@/lib/billing/membership'
import { membershipDestination } from '@/lib/billing/navigation'
import { membershipTestPaymentsEnabled, wordReviewPaymentLink } from '@/lib/billing/config'

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ checkout?: string; order?: string; next?: string }> }) {
  const [user, params] = await Promise.all([getCurrentSupabaseUser(), searchParams])
  if (!user) redirect('/login?next=%2Fbilling')
  const snapshot = await loadWebLicenseAccessSnapshot(createSupabaseServiceRoleClient(), user.id)
  const profile = snapshot.profile
  if (profile?.role === 'admin') redirect('/admin')
  return <MembershipCenter userId={user.id} accountLabel={profile?.email || profile?.phone || user.email || '当前账号'}
    initialMembership={membershipSummary(snapshot)} checkout={params.checkout} returnOrder={params.order}
    paymentAvailable={membershipTestPaymentsEnabled()} destination={membershipDestination(params.next)}
    wordReviewPayment={wordReviewPaymentLink()} />
}
