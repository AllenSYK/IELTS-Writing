import { notFound } from 'next/navigation'
import { ComponentPreview } from './ComponentPreview'

export const metadata = {
  title: '设计系统预览',
  robots: { index: false, follow: false }
}

export const dynamic = 'force-dynamic'

export default function DesignSystemPage() {
  if (process.env.NODE_ENV !== 'development' && process.env.IELTS_DESIGN_PREVIEW !== '1') notFound()
  return <ComponentPreview />
}
