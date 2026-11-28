import Link from 'next/link'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { requireWebAdmin } from '@/lib/web-license/auth'
import { AdminModelsClient } from './AdminModelsClient'

export const metadata: Metadata = {
  title: '模型配置'
}

export default async function AdminModelsPage() {
  try {
    await requireWebAdmin()
  } catch (error) {
    if (error instanceof Response && error.status === 401) redirect('/admin/login')
    if (error instanceof Response && error.status === 403) redirect('/admin/login?reason=not_admin')
    throw error
  }

  return <>
    <div className="admin-section"><Link href="/admin/models/quota">成本与会员额度</Link></div>
    <AdminModelsClient />
  </>
}
