import { redirect } from 'next/navigation'
import { requireWebAdmin } from '@/lib/web-license/auth'
import { InvitationAdmin } from './InvitationAdmin'

export const metadata = { title: '邀请与奖励' }

export default async function AdminInvitationsPage() {
  try {
    await requireWebAdmin()
  } catch (error) {
    if (error instanceof Response) redirect('/admin/login')
    throw error
  }
  return <InvitationAdmin />
}
