import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowRight, BookOpen, ClipboardList, FileText, Timer } from 'lucide-react'
import { BrandLogo } from '@/components/BrandLogo'
import { BRAND_ICON_ALT, BRAND_NAME, BRAND_OG_IMAGE, SITE_ORIGIN } from '@/lib/brand'
import styles from './home.module.css'

const title = '雅思写作 AI 批改与机考模拟'
const description = '在线练习 IELTS Academic Task 1 和 Task 2，获得雅思写作批改、四项估分、中文批注与修改建议。支持 60 分钟写作模考、错题复盘和个性化学习规划。'
const homeUrl = `${SITE_ORIGIN}/`

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: homeUrl },
  openGraph: {
    title: `${title} | ${BRAND_NAME}`,
    description,
    url: homeUrl,
    siteName: BRAND_NAME,
    locale: 'zh_CN',
    type: 'website',
    images: [{ url: BRAND_OG_IMAGE, width: 512, height: 512, alt: BRAND_ICON_ALT }]
  },
  twitter: {
    card: 'summary',
    title: `${title} | ${BRAND_NAME}`,
    description,
    images: [{ url: BRAND_OG_IMAGE, alt: BRAND_ICON_ALT }]
  }
}

const criteria = [
  { name: '任务完成度与任务回应', detail: 'Task 1 看概述和关键信息是否到位，Task 2 看立场是否清楚、论证是否充分。' },
  { name: '连贯与衔接', detail: '检查段落组织、论述推进和句子之间的衔接。' },
  { name: '词汇资源', detail: '检查用词的准确性、多样性和搭配。' },
  { name: '语法多样性与准确性', detail: '检查句式变化、语法和标点。' }
]

const practiceFormats = [
  { title: 'Task 1', description: '图表写作', minutes: '20 分钟' },
  { title: 'Task 2', description: '议论文写作', minutes: '40 分钟' },
  { title: '完整模考', description: '两项连续练习', minutes: '60 分钟' }
]

const features = [
  { icon: Timer, title: '雅思机考模拟', detail: '在浏览器内计时写作。可单练 20 分钟 Task 1 或 40 分钟 Task 2，也可以连续完成两项，模拟 60 分钟写作考试。' },
  { icon: BookOpen, title: '错误分析与错题复盘', detail: '回看历史作文和批改，按错误类型复习句子，重写有问题的表达，留意反复出现的错因。' },
  { icon: ClipboardList, title: '个性化学习规划', detail: '结合目标、可用学习时间和已有写作记录安排练习，把薄弱的评分维度转化为具体的写作任务。' }
]

const questions = [
  { question: '可以用 IELTS Writing AI 练习哪些题型？', answer: '主要面向雅思学术类（IELTS Academic）考生。Task 1 练习描述图表、流程图或地图，Task 2 练习议论文的立场、论证和段落组织。' },
  { question: 'AI 雅思作文批改和人工批改有什么区别？', answer: 'AI 批改便于在日常练习后反复查看四项估分和逐句建议。老师可以结合追问、你的写作习惯和备考目标，进一步讨论论证或表达上的取舍。' },
  { question: 'AI 模拟分数能当作考试成绩吗？', answer: 'AI 估分仅供学习参考。审题、论证深度和语义细节可能被误判，结果也可能和老师或考官的判断有差异。正式成绩以 IELTS 考试结果为准。' },
  { question: '如何开始免费体验？', answer: '通过邮箱注册并登录后，在会员方案页面查看账号的试用资格。试用开通后，从写作练习选择 Task 1、Task 2 或完整模考并提交作文。' }
]

const structuredData = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': `${homeUrl}#website`,
      name: BRAND_NAME,
      url: homeUrl,
      inLanguage: 'zh-CN',
      about: { '@id': `${homeUrl}#app` }
    },
    {
      '@type': 'WebApplication',
      '@id': `${homeUrl}#app`,
      name: BRAND_NAME,
      url: homeUrl,
      description,
      applicationCategory: 'EducationalApplication',
      inLanguage: 'zh-CN',
      image: `${SITE_ORIGIN}${BRAND_OG_IMAGE}`,
      featureList: ['IELTS Task 1 和 Task 2 AI 写作批改', '四项写作模拟评分与中文反馈', ...features.map((feature) => feature.title)]
    }
  ]
}

export default function HomePage() {
  return (
    <div className={styles.page}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, '\\u003c') }} />
      <header className={styles.header}>
        <Link href="/" aria-label="返回首页"><BrandLogo priority /></Link>
        <nav aria-label="首页导航">
          <Link href="/pricing">会员方案</Link>
          <Link href="/login">登录</Link>
          <Link className={styles.secondary} href="/register">注册</Link>
        </nav>
      </header>

      <main id="main-content" data-main-content tabIndex={-1}>
        <section className={styles.hero} aria-labelledby="home-title">
          <div className={styles.intro}>
            <h1 id="home-title">练好雅思写作，<br />知道下次怎么改。</h1>
            <p>练习 IELTS Task 1、Task 2 和完整模考。每次提交后，查看四项 AI 估分、中文批注和修改建议。</p>
            <div className={styles.actions}>
              <Link className={styles.primary} href="/practice" prefetch={false}>开始练习 <ArrowRight size={18} aria-hidden="true" /></Link>
              <Link className={styles.secondary} href="/register">注册体验</Link>
            </div>
          </div>

          <figure className={styles.writingSample}>
            <figcaption><FileText size={18} aria-hidden="true" /> Task 2 写作与批注示例</figcaption>
            <blockquote lang="en">More students are choosing online courses instead of attending classes on campus.</blockquote>
            <p lang="en" className={styles.promptQuestion}>Do the advantages of this development outweigh the disadvantages?</p>
            <div className={styles.annotation}>
              <p lang="en">Online courses give students <mark>more flexibility</mark>.</p>
              <p><strong>任务回应</strong> 说明灵活性具体体现在哪里，再用一个例子支撑观点。</p>
            </div>
          </figure>
        </section>

        <section className={styles.formatStrip} aria-label="练习时长">
          {practiceFormats.map(({ title, description, minutes }) => (
            <div key={title}><strong>{title}</strong><span>{description}</span><span className={styles.duration}>{minutes}</span></div>
          ))}
        </section>

        <section className={styles.rubric} aria-labelledby="home-scoring">
          <div>
            <h2 id="home-scoring">雅思写作四项评分与反馈</h2>
            <p>按评分维度找到下一篇作文最值得改的地方。AI 模拟估分供练习时参考。</p>
          </div>
          <dl>
            {criteria.map(({ name, detail }) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{detail}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className={styles.section} aria-labelledby="home-features">
          <h2 id="home-features">雅思写作练习与复盘</h2>
          <div className={styles.features}>
            {features.map(({ icon: Icon, title, detail }) => (
              <article className={styles.feature} key={title}>
                <h3><Icon size={20} aria-hidden="true" />{title}</h3>
                <p>{detail}</p>
              </article>
            ))}
          </div>
        </section>

        <section className={styles.trial} aria-labelledby="home-trial">
          <div>
            <h2 id="home-trial">免费试用与会员</h2>
            <p>试用开放时，符合资格的账号可体验一次。可选 1 天免绑卡试用，到期自动结束；也可选择 3 天绑卡试用，需先同意后续自动续费。</p>
            <p>会员可使用 AI 批改、写作模考、历史记录、错题本和学习规划。登录后可查看试用资格、当前方案和开通方式。</p>
          </div>
          <Link className={styles.secondary} href="/pricing#free-trial">查看试用资格 <ArrowRight size={17} aria-hidden="true" /></Link>
        </section>

        <section className={styles.section} aria-labelledby="home-faq">
          <h2 id="home-faq">常见问题</h2>
          <div className={styles.faq}>
            {questions.map(({ question, answer }) => (
              <details key={question}>
                <summary>{question}</summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <span>{BRAND_NAME}</span>
        <nav aria-label="页脚导航">
          <Link href="/terms">服务条款</Link>
          <Link href="/privacy">隐私政策</Link>
          <Link href="/resources">写作范文与学习资料</Link>
        </nav>
      </footer>
    </div>
  )
}
