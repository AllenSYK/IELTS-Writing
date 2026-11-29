import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowDown, ArrowRight } from 'lucide-react'
import { BrandLogo } from '@/components/BrandLogo'
import { WebsiteDemo } from '@/components/website/WebsiteDemo'
import { PageFrame } from '@/components/ui/layout'
import { WebsiteTheme } from '@/components/website/WebsiteTheme'
import { BRAND_ICON_ALT, BRAND_LOGO_SRC, BRAND_NAME, BRAND_OG_IMAGE, SITE_ORIGIN } from '@/lib/brand'
import { websiteDemo } from '@/lib/website-demo'
import styles from './website.module.css'

const title = '雅思写作 AI 批改、出题与机考模拟'
const description = '空与梦提供雅思 Task 1 和 Task 2 出题与练习、四项估分、中文逐句批注及 60 分钟机考模拟。'
const url = `${SITE_ORIGIN}/`
const image = { url: BRAND_OG_IMAGE, width: 512, height: 512, alt: BRAND_ICON_ALT }
export const metadata: Metadata = {
  title, description, alternates: { canonical: url },
  openGraph: { title, description, url, siteName: BRAND_NAME, type: 'website', locale: 'zh_CN', images: [image] },
  twitter: { card: 'summary', title, description, images: [image] }
}

const organization = `${url}#organization`
const application = `${url}#application`
const structuredData = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'Organization', '@id': organization, name: BRAND_NAME, url, logo: SITE_ORIGIN + BRAND_LOGO_SRC },
    { '@type': 'WebSite', '@id': `${url}#website`, name: BRAND_NAME, url, inLanguage: 'zh-CN',
      publisher: { '@id': organization }, about: { '@id': application } },
    { '@type': ['SoftwareApplication', 'WebApplication'], '@id': application, name: BRAND_NAME, url, description,
      applicationCategory: 'EducationalApplication', operatingSystem: 'Web', inLanguage: 'zh-CN', publisher: { '@id': organization },
      featureList: ['Task 1 和 Task 2 出题与练习', '四项模拟评分和逐句批注', '60 分钟机考模拟', '错题本与学习规划'] }
  ]
}
const restoreTheme = `try{var t=localStorage.getItem('ielts-public-theme');if(t==='light'||t==='dark')document.documentElement.dataset.publicTheme=t}catch{}`

export default function HomePage() {
  return <div className={styles.site} data-public-site>
    <script dangerouslySetInnerHTML={{ __html: restoreTheme }} />
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, '\\u003c') }} />
    <a href="#main-content" className={styles.skip}>跳至正文</a>
    <header className={styles.header}>
      <Link href="/" prefetch={false} className={styles.brand} aria-current="page"><BrandLogo size="sm" showName /></Link>
      <nav aria-label="官网导航">
        <Link className="ds-inline-link" href="/#demo" prefetch={false}>产品演示</Link>
        <Link className="ds-inline-link" href="/pricing" prefetch={false}>会员方案</Link>
      </nav>
      <div className={styles.headerActions}>
        <WebsiteTheme />
        <Link className="ds-button ds-button--secondary" href="/login" prefetch={false}>登录</Link>
      </div>
    </header>
    <PageFrame id="main-content" width="wide" className={styles.main}>
      <section className={styles.hero} aria-labelledby="home-title">
        <h1 id="home-title">雅思写作 AI 批改<br />与机考模拟</h1>
        <div className="ds-stack">
          <p>用 AI 出题练习 Task 1 和 Task 2，或完成一场 60 分钟机考模拟。交卷后查看四项估分、中文逐句批注和修改建议。</p>
          <div className="ds-actions">
            <Link className="ds-button ds-button--primary" href="/practice" prefetch={false}>开始写作练习 <ArrowRight size={18} aria-hidden="true" /></Link>
            <a className="ds-button ds-button--quiet" href="#demo">查看产品演示 <ArrowDown size={16} aria-hidden="true" /></a>
          </div>
        </div>
      </section>
      <section className={styles.section} id="demo" aria-labelledby="demo-heading">
        <div className={styles.sectionHeader}>
          <h2 id="demo-heading">从写作到批改</h2>
          <p>原创演示案例 · 固定批改报告</p>
        </div>
        <WebsiteDemo record={websiteDemo} />
      </section>
      <section className={styles.section} aria-labelledby="faq-heading">
        <h2 id="faq-heading">常见问题</h2>
        <details><summary>可以练习哪些写作题型？</summary><p>支持 Task 1 图表、地图、流程图和信件，Task 2 议论文，以及完整写作模考。</p></details>
        <details><summary>AI 批改会提供什么反馈？</summary><p>每篇作答可查看模拟总分、四项估分、总体评价和逐句修改建议。</p></details>
        <details><summary>怎样回顾写作进展？</summary><p>从历史报告复盘作文，在错题本练习薄弱项，并在学习分析中查看可比的写作记录。</p></details>
      </section>
    </PageFrame>
    <footer className={styles.footer}>
      <Link href="/" prefetch={false}><BrandLogo size="sm" showName /></Link>
      <nav aria-label="官网页脚">
        <Link href="/terms" prefetch={false}>服务条款</Link>
        <Link href="/privacy" prefetch={false}>隐私政策</Link>
      </nav>
    </footer>
  </div>
}
