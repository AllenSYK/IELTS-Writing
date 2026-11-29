import { redirect } from 'next/navigation'
import { requireWebAdmin } from '@/lib/web-license/auth'
import { LearningAdmin } from './LearningAdmin'

export const metadata = { title: '学习与专项诊断' }

export default async function AdminLearningPage() {
  try {
    await requireWebAdmin()
  } catch (error) {
    if (error instanceof Response) redirect('/admin/login')
    throw error
  }
  return <LearningAdmin />
}
