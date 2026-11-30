import { WorkspaceFrame } from '@/components/ui/WorkspaceControls'
import { Panel } from '@/components/ui/controls'
import { LegalSections } from '@/components/legal/LegalSections'
import { PrivacyEffectiveDate, PrivacySections } from '@/lib/legal-content'

export const metadata = { title: '隐私政策', alternates: { canonical: '/privacy' } }

export default function PrivacyPage() {
  return (
    <WorkspaceFrame width="reading" aria-label="隐私政策">
      <div className="ds-stack">
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ds-muted)' }}>
          空与梦的雅思写作 · 生效日期：{PrivacyEffectiveDate} · 最近更新：{PrivacyEffectiveDate}
        </p>
        <Panel className="ds-inset">
          <LegalSections sections={PrivacySections} />
        </Panel>
      </div>
    </WorkspaceFrame>
  )
}
