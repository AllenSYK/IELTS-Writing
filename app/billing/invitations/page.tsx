import { redirect } from 'next/navigation'
import { getCurrentSupabaseUser } from '@/lib/web-license/auth'
import { MembershipInvitations } from '@/components/billing/MembershipInvitations'

export const metadata = { title: '邀请码与奖励' }

export default async function InvitationsPage() {
  const user = await getCurrentSupabaseUser()
  if (!user) redirect('/login?next=%2Fbilling%2Finvitations')
  return <MembershipInvitations userId={user.id} />
}
