import Link from 'next/link'
import { WorkspaceFrame } from '@/components/ui/WorkspaceControls'
import { UploadedTaskPanel } from '@/components/practice/UploadedTaskPanel'

export default function UploadPracticePage() {
  return (
    <WorkspaceFrame width="reading" aria-label="上传题目">
      <div className="ds-stack">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <p style={{ margin: 0, fontSize: 14, color: 'var(--ds-muted)' }}>
            上传题目图片或文本用于个人练习，所有上传内容仅本人可见，不会进入公共共享题库。
          </p>
          <Link href="/practice" className="ds-button ds-button--secondary">
            返回写作练习
          </Link>
        </div>
        <UploadedTaskPanel />
      </div>
    </WorkspaceFrame>
  )
}
