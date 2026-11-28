import { redirect } from 'next/navigation'
import Link from 'next/link'
import { AdminPageHeader } from '@/components/admin/AdminPageHeader'
import { requireWebAdmin } from '@/lib/web-license/auth'
import { FeatureReview } from './FeatureReview'

export const metadata = { title: '题目特征与能力参数' }

export default async function FeatureReviewPage() {
  try {
    await requireWebAdmin()
  } catch (error) {
    if (error instanceof Response) redirect('/admin/login')
    throw error
  }
  return <main className="admin-section" data-main-content tabIndex={-1}>
    <AdminPageHeader title="题目特征与能力参数" actions={<Link href="/admin/past-papers/intake">题库导入与审核</Link>} />
    <FeatureReview />
  </main>
}
