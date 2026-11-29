import { redirect } from 'next/navigation'
import { requireWebAdmin } from '@/lib/web-license/auth'
import { AnnouncementAdmin } from './AnnouncementAdmin'

export const metadata = { title: '全站公告' }

export default async function AdminAnnouncementsPage() {
  try {
    await requireWebAdmin()
  } catch (error) {
    if (error instanceof Response) redirect('/admin/login')
    throw error
  }
  return <AnnouncementAdmin />
}
