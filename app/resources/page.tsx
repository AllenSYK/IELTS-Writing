import type { Metadata } from 'next'
import { GlassPanel } from '@/components/app-ui'

export const metadata: Metadata = {
  title: '雅思写作范文与学习资料',
  description: '查阅 IELTS 官方学术类和培训类写作样题、考生范文与评分说明。'
}

const resources = [
  {
    title: '学术类（A 类）写作样题',
    description: '从 Task 1 图表和 Task 2 议论文开始，参考官方样题和考官点评。',
    href: 'https://ielts.org/take-a-test/preparation-resources/sample-test-questions/academic-test',
    samples: 'https://ielts.org/cdn/computer-delivered-sample-tests-academic-writing/ielts-academic-writing-example-responses-to-parts-1-and-2-with-band-scores-and-examiner-comments.pdf'
  },
  {
    title: '培训类（G 类）写作样题',
    description: '练习 Task 1 书信和 Task 2 议论文，查看带考官评语的考生作答。',
    href: 'https://ielts.org/take-a-test/preparation-resources/sample-test-questions/general-training-test',
    samples: 'https://ielts.org/cdn/computer-delivered-sample-tests-general-training-writing/ielts-general-training-writing-example-responses-to-parts-1-and-2-with-band-scores-and-examiner-comments.pdf'
  },
  {
    title: '写作评分标准与备考资料',
    description: '对照四项评分标准，理解考官如何评价写作表现。',
    href: 'https://ielts.org/take-a-test/preparation-resources/writing-test-resources',
    descriptors: 'https://ielts.org/cdn/Guides/ielts-writing-band-descriptors.pdf'
  }
]

export default function ResourcesPage() {
  return (
    <main className="ui-page" data-main-content tabIndex={-1}>
      <section className="legal-main">
        <header className="page-section-header">
          <h1>写作范文与学习资料</h1>
        </header>
        <GlassPanel className="legal-card">
          {resources.map(({ title, description, href, samples, descriptors }) => (
            <section key={href}>
              <h2 className="ui-title-md"><a href={href}>{title}</a></h2>
              <p className="ui-body-md">{description}</p>
              {samples ? <p><a href={samples}>IELTS 官方考生作答与考官评语（PDF）</a></p> : null}
              {descriptors ? <p><a href={descriptors}>IELTS 官方写作分档标准（PDF）</a></p> : null}
            </section>
          ))}
        </GlassPanel>
      </section>
    </main>
  )
}
