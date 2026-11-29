import { GlassPanel } from '@/components/app-ui'
import { LegalSections } from '@/components/legal/LegalSections'
import { TermsSections, TermsEffectiveDate, TermsLastUpdatedDate } from '@/lib/legal-content'

export const metadata = { title: '服务条款', alternates: { canonical: '/terms' } }

export default function TermsPage() {
  return (
    <main className="ui-page" data-main-content tabIndex={-1}>
      <section className="legal-main">
        <header className="page-section-header">
          <div>
            <p className="ui-body-md">空与梦的雅思写作</p>
            <p className="ui-body-md" style={{ color: 'var(--text-secondary)', marginTop: 4 }}>
              生效日期：{TermsEffectiveDate} · 最近更新：{TermsLastUpdatedDate}
            </p>
          </div>
        </header>
        <GlassPanel className="legal-card">
          <LegalSections sections={TermsSections} />
        </GlassPanel>
      </section>
    </main>
  )
}
