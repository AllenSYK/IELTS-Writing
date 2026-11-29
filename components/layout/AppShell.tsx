'use client'

import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { AppHeader } from './AppHeader'
import { Drawer } from '@/components/ui/overlays'
import { Sidebar, SidebarLinks } from './Sidebar'
import { useWorkspaceScroll } from './useWorkspaceScroll'

const routeMeta: Array<{ match: (pathname: string) => boolean; title: string }> = [
  { match: (pathname) => pathname === '/billing/invitations', title: '邀请好友' },
  { match: (pathname) => pathname === '/settings', title: '账号设置' },
  { match: (pathname) => ['/dashboard', '/billing'].includes(pathname), title: '会员中心' },
  { match: (pathname) => pathname.startsWith('/study-plan/errors'), title: '错题本' },
  { match: (pathname) => pathname.startsWith('/study-plan'), title: '学习规划' },
  { match: (pathname) => pathname === '/practice/upload', title: '上传题目' },
  { match: (pathname) => pathname === '/practice', title: '写作练习' },
  { match: (pathname) => pathname.startsWith('/ielts'), title: '雅思真题' },
  { match: (pathname) => pathname.startsWith('/history'), title: '历史记录' },
  { match: (pathname) => pathname.startsWith('/analytics'), title: '学习分析' },
  { match: (pathname) => pathname.startsWith('/result'), title: '批改结果' },
  { match: (pathname) => pathname.startsWith('/support'), title: '帮助与反馈' },
  { match: (pathname) => pathname.startsWith('/terms'), title: '服务条款' },
  { match: (pathname) => pathname.startsWith('/privacy'), title: '隐私政策' }
]

function pageMeta(pathname: string) {
  return routeMeta.find((item) => item.match(pathname)) ?? routeMeta[0]
}

const contentHeadingRoutes = new Set([
  '/practice', '/practice/upload', '/ielts/past-papers', '/result', '/history', '/study-plan', '/analytics',
  '/study-plan/errors', '/study-plan/errors/skills', '/billing', '/billing/invitations', '/settings', '/support'
])

const mobileQuery = '(max-width: 820px)'
const navigationPreference = 'ielts-writing-sidebar'
const navigationPreferenceChanged = 'ielts:sidebar-changed'

function subscribeToViewport(notify: () => void) {
  const query = window.matchMedia(mobileQuery)
  query.addEventListener('change', notify)
  return () => query.removeEventListener('change', notify)
}

function subscribeToPreference(notify: () => void) {
  window.addEventListener('storage', notify)
  window.addEventListener(navigationPreferenceChanged, notify)
  return () => {
    window.removeEventListener('storage', notify)
    window.removeEventListener(navigationPreferenceChanged, notify)
  }
}

function readPreference() {
  try { return window.localStorage.getItem(navigationPreference) !== 'closed' } catch { return true }
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const contentRef = useRef<HTMLDivElement>(null)
  const sidebarRef = useRef<HTMLElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const mobile = useSyncExternalStore(subscribeToViewport, () => window.matchMedia(mobileQuery).matches, () => false)
  const preference = useSyncExternalStore(subscribeToPreference, readPreference, () => true)
  const [localPreference, setLocalPreference] = useState<boolean>()
  const [drawerRoute, setDrawerRoute] = useState<string | null>(null)
  const drawerOpen = mobile && drawerRoute === pathname
  const expanded = localPreference ?? preference
  const fullScreenRoute =
    pathname === '/' ||
    pathname === '/design-system' ||
    pathname.startsWith('/result/print/') ||
    pathname === '/resources' ||
    pathname.startsWith('/resources/') ||
    pathname.startsWith('/write') ||
    pathname.startsWith('/admin') ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/register') ||
    pathname.startsWith('/forgot-password') ||
    pathname.startsWith('/reset-password') ||
    pathname.startsWith('/activate')
    || pathname.startsWith('/pricing')
  const meta = pageMeta(pathname)

  useWorkspaceScroll(contentRef, pathname)

  function toggleSidebar() {
    if (mobile) {
      setDrawerRoute(drawerOpen ? null : pathname)
      return
    }
    const next = !expanded
    try {
      window.localStorage.setItem(navigationPreference, next ? 'open' : 'closed')
      window.dispatchEvent(new Event(navigationPreferenceChanged))
    } catch {
      setLocalPreference(next)
    }
  }

  if (fullScreenRoute) {
    return (
      <div className="app-route-root is-full-screen">
        {children}
      </div>
    )
  }

  return (
    <div className="app-route-root">
      <div className="app-shell" data-workspace={pathname === '/result' ? 'report' : undefined} data-sidebar-expanded={expanded}>
        <Sidebar pathname={pathname} expanded={expanded && !mobile} sidebarRef={sidebarRef} />
        <div className="app-main">
          <AppHeader title={meta.title} hasPageHeading={contentHeadingRoutes.has(pathname)} expanded={mobile ? drawerOpen : expanded}
            controls={mobile ? 'mobile-main-navigation' : 'desktop-main-navigation'} onToggle={toggleSidebar} toggleRef={toggleRef} />
          <div ref={contentRef} data-report-content={pathname === '/result' ? '' : undefined} className={`app-content${pathname === '/billing' ? ' is-member-center' : ''}`}>{children}</div>
        </div>
        <Drawer id="mobile-main-navigation" open={drawerOpen} title="主导航" closeLabel="关闭主导航"
          triggerRef={toggleRef} onClose={() => setDrawerRoute(null)}>
          <SidebarLinks pathname={pathname} onNavigate={() => setDrawerRoute(null)} />
        </Drawer>
      </div>
    </div>
  )
}
