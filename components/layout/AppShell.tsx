'use client'

import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { AppHeader } from './AppHeader'
import { Sidebar } from './Sidebar'
import { StandaloneNavigation } from './StandaloneNavigation'

const routeMeta: Array<{ match: (pathname: string) => boolean; title: string }> = [
  { match: (pathname) => pathname === '/settings', title: '账号设置' },
  { match: (pathname) => ['/dashboard', '/billing'].includes(pathname), title: '会员中心' },
  { match: (pathname) => pathname.startsWith('/study-plan/errors'), title: '错题本' },
  { match: (pathname) => pathname.startsWith('/study-plan'), title: '学习规划' },
  { match: (pathname) => pathname === '/practice', title: '写作练习' },
  { match: (pathname) => pathname.startsWith('/ielts'), title: '真题题库' },
  { match: (pathname) => pathname.startsWith('/history'), title: '历史记录' },
  { match: (pathname) => pathname.startsWith('/analytics'), title: '学习分析' },
  { match: (pathname) => pathname.startsWith('/result'), title: '批改结果' },
  { match: (pathname) => pathname.startsWith('/support'), title: '帮助与反馈' },
  { match: (pathname) => pathname.startsWith('/resources'), title: '写作学习资料' },
  { match: (pathname) => pathname.startsWith('/terms'), title: '服务条款' },
  { match: (pathname) => pathname.startsWith('/privacy'), title: '隐私政策' }
]

function pageMeta(pathname: string) {
  return routeMeta.find((item) => item.match(pathname)) ?? routeMeta[0]
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const contentRef = useRef<HTMLDivElement>(null)
  const standaloneDocument = ['/terms', '/privacy', '/support', '/resources'].includes(pathname)
  const fullScreenRoute =
    pathname === '/' ||
    pathname.startsWith('/write') ||
    pathname.startsWith('/admin') ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/register') ||
    pathname.startsWith('/forgot-password') ||
    pathname.startsWith('/reset-password') ||
    pathname.startsWith('/activate')
    || pathname.startsWith('/pricing') || standaloneDocument
  const meta = pageMeta(pathname)

  useLayoutEffect(() => {
    const container = contentRef.current
    if (container) {
      container.scrollTo({ top: 0, left: 0, behavior: 'auto' })
    }
  }, [pathname])

  if (fullScreenRoute) {
    return (
      <div className={`app-route-root is-full-screen${standaloneDocument ? ' standalone-document' : ''}`}>
        {standaloneDocument ? <StandaloneNavigation /> : null}
        {children}
      </div>
    )
  }

  return (
    <div className="app-route-root">
      <div className={`app-shell${pathname === '/result' ? ' is-report' : ''}`}>
        <Sidebar />
        <div className="app-main">
          <AppHeader title={meta.title} />
          <div ref={contentRef} className={`app-content${pathname === '/billing' ? ' is-member-center' : ''}`}>{children}</div>
        </div>
      </div>
    </div>
  )
}
