import { GlassPanel } from '@/components/app-ui'
import { LegalSections } from '@/components/legal/LegalSections'
import { LegalContactEmail, PrivacyEffectiveDate, PrivacyLastUpdatedDate, PrivacySections } from '@/lib/legal-content'

export default function PrivacyPage() {
  return (
    <main className="ui-page" data-main-content tabIndex={-1}>
      <section className="legal-main">
        <header className="page-section-header">
          <div>
            <h1>隐私政策</h1>
            <p className="ui-body-md">空与梦的雅思写作</p>
            <p className="ui-body-md" style={{ color: 'var(--text-secondary)', marginTop: 4 }}>
              生效日期：{PrivacyEffectiveDate} · 最近更新：{PrivacyLastUpdatedDate}
            </p>
            <a href={`mailto:${LegalContactEmail}`}>提交隐私或数据请求</a>
          </div>
        </header>
        <GlassPanel className="legal-card">
          <LegalSections sections={PrivacySections} />
        </GlassPanel>
      </section>
    </main>
  )
}
