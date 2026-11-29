import Link from 'next/link'
import { PageFrame, PageHeading } from '@/components/ui/layout'
import { UploadedTaskPanel } from '@/components/practice/UploadedTaskPanel'

export default function UploadPracticePage() {
  return (
    <PageFrame width="reading">
      <PageHeading title="上传题目" actions={<Link href="/practice" className="ds-button ds-button--secondary">返回写作练习</Link>} />
      <UploadedTaskPanel />
    </PageFrame>
  )
}
