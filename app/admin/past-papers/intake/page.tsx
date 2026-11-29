import { redirect } from 'next/navigation'
import Link from 'next/link'
import { requireWebAdmin } from '@/lib/web-license/auth'
import { AdminPageHeader } from '@/components/admin/AdminPageHeader'
import { QuestionBankIntake } from './QuestionBankIntake'

export const metadata = { title: '题库导入与审核' }

export default async function QuestionBankIntakePage() {
  try {
    await requireWebAdmin()
  } catch (error) {
    if (error instanceof Response && error.status === 401) redirect('/admin/login')
    if (error instanceof Response && error.status === 403) redirect('/admin/login?reason=not_admin')
    throw error
  }
  return <main className="admin-section" data-main-content tabIndex={-1}>
    <AdminPageHeader title="题库导入与审核" actions={<>
      <Link className="ds-button ds-button--secondary" href="/admin/past-papers/features">题目特征与能力参数</Link>
      <Link className="ds-button ds-button--secondary" href="/admin/past-papers">返回真题题库</Link>
    </>} />
    <QuestionBankIntake />
  </main>
}
