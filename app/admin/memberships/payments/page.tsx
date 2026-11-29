import { redirect } from 'next/navigation'
import { requireWebAdmin } from '@/lib/web-license/auth'
import { membershipTestPaymentsEnabled } from '@/lib/billing/config'
import { MembershipPaymentsAdmin } from './MembershipPaymentsAdmin'

export const metadata = { title: '会员订单与扫码核验' }

export default async function MembershipPaymentsPage() {
  try {
    await requireWebAdmin()
  } catch (error) {
    if (error instanceof Response && error.status === 401) redirect('/admin/login')
    if (error instanceof Response && error.status === 403) redirect('/admin/login?reason=not_admin')
    throw error
  }
  return <MembershipPaymentsAdmin enabled={membershipTestPaymentsEnabled()} />
}
