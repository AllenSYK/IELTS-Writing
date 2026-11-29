import { GlassPanel } from '@/components/app-ui'
import { LegalSections } from '@/components/legal/LegalSections'
import { PrivacyEffectiveDate, PrivacySections } from '@/lib/legal-content'

export const metadata = { title: '隐私政策', alternates: { canonical: '/privacy' } }

export default function PrivacyPage() {
  return (
    <main className="ui-page" data-main-content tabIndex={-1}>
      <section className="legal-main">
        <header className="page-section-header">
          <div>
            <p className="ui-body-md">空与梦的雅思写作</p>
            <p className="ui-body-md" style={{ color: 'var(--text-secondary)', marginTop: 4 }}>
              生效日期：{PrivacyEffectiveDate} · 最近更新：{PrivacyEffectiveDate}
            </p>
          </div>
        </header>
        <GlassPanel className="legal-card">
          <LegalSections sections={PrivacySections} />
        </GlassPanel>
      </section>
    </main>
  )
}
