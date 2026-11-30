import { WorkspaceFrame } from '@/components/ui/WorkspaceControls'
import { Panel } from '@/components/ui/controls'
import { LegalSections } from '@/components/legal/LegalSections'
import { TermsSections, TermsEffectiveDate, TermsLastUpdatedDate } from '@/lib/legal-content'

export const metadata = { title: '服务条款', alternates: { canonical: '/terms' } }

export default function TermsPage() {
  return (
    <WorkspaceFrame width="reading" aria-label="服务条款">
      <div className="ds-stack">
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ds-muted)' }}>
          空与梦的雅思写作 · 生效日期：{TermsEffectiveDate} · 最近更新：{TermsLastUpdatedDate}
        </p>
        <Panel className="ds-inset">
          <LegalSections sections={TermsSections} />
        </Panel>
      </div>
    </WorkspaceFrame>
  )
}
