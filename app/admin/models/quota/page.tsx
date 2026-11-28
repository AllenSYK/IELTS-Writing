import { redirect } from 'next/navigation'
import { requireWebAdmin } from '@/lib/web-license/auth'
import { AdminQuotaPanel } from './AdminQuotaPanel'

export const metadata = { title: '成本与会员额度' }

export default async function AdminQuotaPage() {
  try {
    await requireWebAdmin()
  } catch (error) {
    if (error instanceof Response) redirect('/admin/login')
    throw error
  }
  return <AdminQuotaPanel />
}
