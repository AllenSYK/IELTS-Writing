import type { Metadata } from 'next'
import { HomePageView } from '@/components/website/HomePageView'
import { BRAND_ICON_ALT, BRAND_NAME, BRAND_OG_IMAGE, SITE_ORIGIN } from '@/lib/brand'

const title = '雅思写作 AI 批改、出题与机考模拟'
const description =
  '空与梦是基于 IELTS 写作评分标准的 AI 写作批改与学习平台，提供 Task 1 和 Task 2 出题与真题练习、60 分钟机考模拟、四项模拟估分、中文逐句批注、错题专项与 14 天自适应学习规划。'
const url = `${SITE_ORIGIN}/`
const image = { url: BRAND_OG_IMAGE, width: 512, height: 512, alt: BRAND_ICON_ALT }

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: url },
  openGraph: {
    title,
    description,
    url,
    siteName: BRAND_NAME,
    type: 'website',
    locale: 'zh_CN',
    images: [image]
  },
  twitter: {
    card: 'summary',
    title,
    description,
    images: [image]
  }
}

export default function HomePage() {
  return <HomePageView />
}
