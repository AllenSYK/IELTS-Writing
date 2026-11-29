import Link from 'next/link'
import { UploadedTaskPanel } from '@/components/practice/UploadedTaskPanel'

export default function UploadPracticePage() {
  return (
    <main className="mode-page" data-main-content tabIndex={-1}>
      <section className="mode-main">
        <Link href="/practice" className="ds-button ds-button--secondary">返回写作练习</Link>
        <UploadedTaskPanel />
      </section>
    </main>
  )
}
