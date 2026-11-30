'use client'

import { Suspense } from 'react'
import Link from 'next/link'
import { ArrowDown, ArrowRight, ArrowUpRight } from 'lucide-react'
import { BrandLogo } from '@/components/BrandLogo'
import { PageFrame } from '@/components/ui/layout'
import { FocusModalityGuard } from '@/components/website/FocusModalityGuard'
import { HomeHeader } from '@/components/website/HomeHeader'
import { RegisterInviteLink } from '@/components/website/RegisterInviteLink'
import { WebsiteDemo } from '@/components/website/WebsiteDemo'
import { BRAND_LOGO_SRC, BRAND_NAME, SITE_ORIGIN } from '@/lib/brand'
import { websiteDemo } from '@/lib/website-demo'
import styles from '@/app/website.module.css'

const url = `${SITE_ORIGIN}/`
const description =
  '空与梦提供雅思 Task 1 和 Task 2 出题与真题练习、四项模拟估分、中文逐句批注、60 分钟机考模拟与 14 天自适应学习规划。'

const organizationId = `${url}#organization`
const applicationId = `${url}#application`
const structuredDataJson = JSON.stringify({
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': organizationId,
      name: BRAND_NAME,
      url,
      logo: SITE_ORIGIN + BRAND_LOGO_SRC
    },
    {
      '@type': 'WebSite',
      '@id': `${url}#website`,
      name: BRAND_NAME,
      url,
      inLanguage: 'zh-CN',
      publisher: { '@id': organizationId },
      about: { '@id': applicationId }
    },
    {
      '@type': ['SoftwareApplication', 'WebApplication'],
      '@id': applicationId,
      name: BRAND_NAME,
      url,
      description,
      applicationCategory: 'EducationalApplication',
      operatingSystem: 'Web',
      inLanguage: 'zh-CN',
      publisher: { '@id': organizationId },
      featureList: [
        'Task 1 和 Task 2 出题与真题练习',
        '四项模拟评分、中文总评和原文逐句批注',
        '60 分钟双任务完整机考模拟',
        '31 项技能错题专项与 14 天自适应学习规划'
      ]
    }
  ]
}).replace(/</g, '\\u003c')

const restoreThemeScript = `try{var t=localStorage.getItem('ielts-public-theme');if(t==='light'||t==='dark')document.documentElement.dataset.publicTheme=t}catch{}`

const JOURNEY_STEPS = [
  { step: '01', label: '开始写作', detail: 'Task 1 / Task 2 / 完整模考' },
  { step: '02', label: 'AI 四项批改', detail: 'Overall 与分项依据定位' },
  { step: '03', label: '理解逐句错误', detail: '原文波浪线与锚定浮窗' },
  { step: '04', label: '专项训练与规划', detail: '31 项技能与 14 天滚动排程' }
] as const

const WRITING_CAPABILITIES = [
  {
    code: 'Task 1',
    title: '图表、地图、流程图与书信全覆盖',
    body: '支持折线图、柱状图、饼图、表格、地图、流程图、组合图及培训类书信。按子类型精准出题，聚焦数据分组、趋势归纳与 Overview 表达。',
    meta: '建议 20 分钟 · 至少 150 词'
  },
  {
    code: 'Task 2',
    title: '安静沉浸的议论文写作环境',
    body: '涵盖观点同意、双边讨论、利弊评估、原因对策与双问结构。配备实时字数统计、草稿自动保存与异常断网恢复，让你把注意力留在段落论证上。',
    meta: '建议 40 分钟 · 至少 250 词'
  },
  {
    code: 'Full Mock',
    title: '60 分钟双任务完整机考模拟',
    body: '在同一场 60 分钟倒计时中依次完成 Task 1 与 Task 2，支持两篇独立批改，并严格按官方 1:2 权重合成模拟总分，完整复盘时间分配。',
    meta: '60 分钟倒计时 · 1:2 权重模拟总分'
  },
  {
    code: 'Sources',
    title: '真题筛选、AI 出题与自定义上传',
    body: '登录工作台后可按题型与主题筛选已收录真题、按条件实时 AI 出题，或上传文字与图片题干经本人核对后直接作答（官网不公开展示完整题库）。',
    meta: '登录后于练习工作台开放'
  }
] as const

const CORE_FAQ_ITEMS = [
  {
    q: '可以练习哪些写作题型？',
    a: '支持 Task 1 图表、地图、流程图和信件，Task 2 议论文，以及完整写作模考。'
  },
  {
    q: 'AI 批改会提供什么反馈？',
    a: '每篇作答可查看模拟总分、四项估分、总体评价和逐句修改建议。'
  },
  {
    q: '怎样回顾写作进展？',
    a: '从历史报告复盘作文，在错题本练习薄弱项，并在学习分析中查看可比的写作记录。'
  }
] as const

const EXTRA_FAQ_ITEMS = [
  {
    q: '完整机考模拟的分数如何计算？',
    a: 'Task 1 与 Task 2 各自按四项官方评分标准计算原始均分，完整模考按 1:2 权重合并并遵循半分档规则显示平台模拟估分。'
  },
  {
    q: '会员到期后还能查看以前的作文与报告吗？',
    a: '可以。登录后仍可查阅个人历史作文与已生成的批改报告；发起新的 AI 批改、出题与图片识别需要有效会员。'
  }
] as const

function JourneyStripSection() {
  return (
    <ol className={styles.journeyStrip} aria-label="雅思写作学习闭环">
      {JOURNEY_STEPS.map((item) => (
        <li key={item.step} className={styles.journeyItem}>
          <span className={styles.journeyStepNum} aria-hidden="true">
            {item.step}
          </span>
          <div className={styles.journeyCopy}>
            <span className={styles.journeyLabel}>{item.label}</span>
            <span className={styles.journeyDetail}>{item.detail}</span>
          </div>
        </li>
      ))}
    </ol>
  )
}

function ModesFallback() {
  return (
    <section className={styles.modesSection} id="modes" aria-labelledby="modes-heading">
      <h2 id="modes-heading" className={styles.sectionTitle}>
        安静专注的写作空间，匹配每一种备考阶段
      </h2>
      <p className={styles.sectionLead}>
        覆盖 Task 1 图表与书信、Task 2 议论文及 60 分钟完整机考模拟。
      </p>
    </section>
  )
}

function ModesSection() {
  return (
    <section className={styles.modesSection} id="modes" aria-labelledby="modes-heading">
      <div className={styles.modesLayout}>
        <div className={styles.modesIntro}>
          <p className={styles.sectionEyebrow}>写作与题源体系</p>
          <h2 id="modes-heading" className={styles.sectionTitle}>
            安静专注的写作空间，匹配每一种备考阶段
          </h2>
          <p className={styles.sectionLead}>
            无论是日常二十分钟精练图表概述，还是考前六十分钟双任务限时演练，练习、批改与历史复盘共享同一套清晰稳定的界面语言。
          </p>
        </div>

        <ul className={styles.modesList}>
          {WRITING_CAPABILITIES.map((item) => (
            <li key={item.code} className={styles.modeRow}>
              <span className={styles.modeCode} lang="en">
                {item.code}
              </span>
              <div className={styles.modeContent}>
                <h3 className={styles.modeTitle}>{item.title}</h3>
                <p className={styles.modeBody}>{item.body}</p>
                <p className={styles.modeMeta}>{item.meta}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

function ClosingBand() {
  return (
    <div className={styles.closingBand}>
      <div className={styles.closingCopy}>
        <h2 className={styles.closingTitle}>开始你的下一篇认真写作</h2>
        <p className={styles.closingBody}>
          注册空与梦账号即可进入写作工作台，使用 Task 1 / Task 2 练习、AI 批改与学习复盘。
        </p>
      </div>
      <div className={styles.closingActions}>
        <RegisterInviteLink className={styles.primaryCta}>
          <span>免费注册账号</span>
          <ArrowRight size={16} strokeWidth={1.85} aria-hidden="true" />
        </RegisterInviteLink>
        <Link className={styles.secondaryCta} href="/pricing" prefetch={false}>
          <span>查看会员方案</span>
          <ArrowUpRight size={16} strokeWidth={1.85} aria-hidden="true" />
        </Link>
      </div>
    </div>
  )
}

function StaticFooterFallback() {
  return (
    <footer className={styles.footer}>
      <div className={styles.footerInner}>
        <span>{BRAND_NAME}</span>
        <nav className={styles.footerNav} aria-label="官网页脚">
          <Link href="/pricing" prefetch={false}>会员方案</Link>
          <Link href="/terms" prefetch={false}>服务条款</Link>
          <Link href="/privacy" prefetch={false}>隐私政策</Link>
        </nav>
      </div>
    </footer>
  )
}

function FullFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.footerInner}>
        <div className={styles.footerBrand}>
          <Link href="/" prefetch={false} className={styles.footerLogoLink}>
            <BrandLogo size="sm" showName />
          </Link>
          <p className={styles.footerColophon}>
            以雅思写作官方四项标准为尺度，陪伴每一次沉静练习。平台模拟估分仅供学习参考，与官方考试机构无隶属关系。
          </p>
        </div>
        <nav className={styles.footerNav} aria-label="官网页脚">
          <Link href="/pricing" prefetch={false}>
            会员方案
          </Link>
          <Link href="/login" prefetch={false}>
            账号登录
          </Link>
          <Link href="/terms" prefetch={false}>
            服务条款
          </Link>
          <Link href="/privacy" prefetch={false}>
            隐私政策
          </Link>
        </nav>
      </div>
    </footer>
  )
}

export function HomePageView() {
  return (
    <div className={styles.site} data-public-site>
      <script dangerouslySetInnerHTML={{ __html: restoreThemeScript }} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: structuredDataJson }}
      />
      <FocusModalityGuard />

      <a href="#main-content" className={styles.skip}>
        跳至正文
      </a>

      <HomeHeader />

      <PageFrame id="main-content" width="wide" className={styles.main}>
        {/* Section 1: Calm Editorial Hero */}
        <section className={styles.hero} aria-labelledby="home-title">
          <div className={styles.heroInner}>
            <p className={styles.heroEyebrow}>空与梦 · 面向真实考场标准的雅思写作工作台</p>
            <h1 id="home-title" className={styles.heroTitle}>
              雅思写作 AI 批改，从落笔到逐句修订
            </h1>
            <p className={styles.heroLead}>
              覆盖 Task 1、Task 2 与 60 分钟完整机考模拟。提交作答后按四项官方评分标准给出模拟估分、中文逐句批注与修改对照，并将薄弱项沉淀为错题专项与 14 天自适应学习规划。
            </p>
            <div className={styles.heroActions}>
              <Link className={styles.primaryCta} href="/practice" prefetch={false}>
                开始写作练习
                <ArrowRight size={17} strokeWidth={1.85} aria-hidden="true" />
              </Link>
              <a className={styles.secondaryCta} href="#demo">
                <span>体验产品工作台</span>
                <ArrowDown size={16} strokeWidth={1.85} aria-hidden="true" />
              </a>
            </div>
          </div>

          <Suspense fallback={null}>
            <JourneyStripSection />
          </Suspense>
        </section>

        {/* Section 2: Unified Real Interactive Product Workbench */}
        <section className={styles.workbenchSection} id="demo" aria-labelledby="demo-heading">
          <div className={styles.sectionHeader}>
            <div className={styles.sectionHeaderMain}>
              <h2 id="demo-heading" className={styles.sectionTitle}>
                从写作到批改
              </h2>
              <p className={styles.sectionLead}>
                在同一工作台内完整体验作答、四项评分、原文批注浮窗、错题专项与 14 天学习规划。
              </p>
            </div>
            <p className={styles.demoProvenance}>
              固定教学演示案例 · 不调用实时 AI，不写入个人数据
            </p>
          </div>

          <WebsiteDemo record={websiteDemo} />
        </section>

        {/* Section 3: Writing Modes & Real Exam Scope */}
        <Suspense fallback={<ModesFallback />}>
          <ModesSection />
        </Suspense>

        {/* Section 4: Concise FAQ & Restrained Closing Band */}
        <section className={styles.faqSection} id="faq" aria-labelledby="faq-heading">
          <div className={styles.faqLayout}>
            <div className={styles.faqIntro}>
              <p className={styles.sectionEyebrow}>使用说明</p>
              <h2 id="faq-heading" className={styles.sectionTitle}>
                常见问题
              </h2>
              <p className={styles.sectionLead}>
                关于支持题型、模拟估分口径与历史报告保存的简要说明。
              </p>
            </div>

            <div className={styles.faqList}>
              {CORE_FAQ_ITEMS.map((item) => (
                <details key={item.q} className={styles.faqItem}>
                  <summary className={styles.faqSummary}>
                    <span>{item.q}</span>
                  </summary>
                  <div className={styles.faqAnswer}>
                    <p>{item.a}</p>
                  </div>
                </details>
              ))}
              <Suspense fallback={null}>
                {EXTRA_FAQ_ITEMS.map((item) => (
                  <details key={item.q} className={styles.faqItem}>
                    <summary className={styles.faqSummary}>
                      <span>{item.q}</span>
                    </summary>
                    <div className={styles.faqAnswer}>
                      <p>{item.a}</p>
                    </div>
                  </details>
                ))}
              </Suspense>
            </div>
          </div>

          <Suspense fallback={null}>
            <ClosingBand />
          </Suspense>
        </section>
      </PageFrame>

      <Suspense fallback={<StaticFooterFallback />}>
        <FullFooter />
      </Suspense>
    </div>
  )
}
