'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BrandLogo } from '@/components/BrandLogo'
import { MaterialIcon } from '@/components/app-ui'
import { handleRovingNavKeyDown } from '@/components/interaction-system'
import { BRAND_NAME } from '@/lib/brand'

type SidebarItem = {
  id: string
  href: string
  label: string
  icon: string
  prefetch: boolean
  match: (pathname: string) => boolean
}

const mainItems: SidebarItem[] = [
  { id: 'ielts', href: '/practice', label: '写作练习', icon: 'edit_note', prefetch: true, match: (pathname) => pathname === '/practice' || pathname.startsWith('/write') },
  { id: 'question-bank', href: '/ielts/past-papers', label: '真题题库', icon: 'auto_stories', prefetch: false, match: (pathname) => pathname.startsWith('/ielts') },
  { id: 'study-plan', href: '/study-plan', label: '学习规划', icon: 'event_note', prefetch: true, match: (pathname) => pathname === '/study-plan' },
  { id: 'error-notebook', href: '/study-plan/errors', label: '错题本', icon: 'fact_check', prefetch: true, match: (pathname) => pathname.startsWith('/study-plan/errors') },
  { id: 'history', href: '/history', label: '历史记录', icon: 'history', prefetch: true, match: (pathname) => pathname.startsWith('/history') || pathname.startsWith('/result') },
  { id: 'analytics', href: '/analytics', label: '学习分析', icon: 'analytics', prefetch: true, match: (pathname) => pathname.startsWith('/analytics') },
  { id: 'home', href: '/billing', label: '会员中心', icon: 'workspace_premium', prefetch: false, match: (pathname) => ['/billing', '/dashboard'].some((route) => pathname.startsWith(route)) }
]

const supportItems: SidebarItem[] = [
  { id: 'settings', href: '/settings', label: '账号设置', icon: 'settings', prefetch: false, match: (pathname) => pathname === '/settings' },
  { id: 'support', href: '/support', label: '帮助与反馈', icon: 'contact_support', prefetch: false, match: (pathname) => pathname.startsWith('/support') },
  { id: 'resources', href: '/resources', label: '写作学习资料', icon: 'menu_book', prefetch: false, match: (pathname) => pathname.startsWith('/resources') },
  { id: 'terms', href: '/terms', label: '服务条款', icon: 'contract', prefetch: false, match: (pathname) => pathname.startsWith('/terms') },
  { id: 'privacy', href: '/privacy', label: '隐私政策', icon: 'privacy_tip', prefetch: false, match: (pathname) => pathname.startsWith('/privacy') }
]

function useOnlineLabel() {
  const [online, setOnline] = useState(true)

  useEffect(() => {
    const update = () => setOnline(window.navigator.onLine)
    update()
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  return online
}

export function Sidebar() {
  const pathname = usePathname()
  const online = useOnlineLabel()
  const [mobileOpen, setMobileOpen] = useState(false)
  const menuRef = useRef<HTMLButtonElement>(null)
  const drawerRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  const activeId = useMemo(() => {
    const allItems = [...mainItems, ...supportItems]
    const matches = allItems.filter((item) => item.match(pathname))
    if (matches.length === 0) return null
    return matches.sort((a, b) => b.href.length - a.href.length)[0].id
  }, [pathname])

  useEffect(() => {
    const timeoutId = window.setTimeout(() => setMobileOpen(false), 0)
    return () => window.clearTimeout(timeoutId)
  }, [pathname])

  useEffect(() => {
    if (!mobileOpen) return
    const menu = menuRef.current
    const appRoot = document.querySelector<HTMLElement>('.app-route-root')
    const wasInert = appRoot?.inert ?? false
    const previousOverflow = document.body.style.overflow
    const viewport = window.matchMedia('(max-width: 900px)')
    if (appRoot) appRoot.inert = true
    document.body.style.overflow = 'hidden'
    const frame = window.requestAnimationFrame(() => closeRef.current?.focus({ preventScroll: true }))
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setMobileOpen(false)
        return
      }
      if (event.key !== 'Tab' || !drawerRef.current) return
      const drawer = drawerRef.current
      const focusables = Array.from(drawer.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'))
      const first = focusables[0]
      const last = focusables.at(-1)
      if (!first || !last) return
      const outside = !drawer.contains(document.activeElement)
      if (event.shiftKey && (document.activeElement === first || outside)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || outside)) {
        event.preventDefault()
        first.focus()
      }
    }
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (!event.matches) setMobileOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    viewport.addEventListener('change', closeOnDesktop)
    return () => {
      window.cancelAnimationFrame(frame)
      if (appRoot) appRoot.inert = wasInert
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
      viewport.removeEventListener('change', closeOnDesktop)
      if (menu?.isConnected && menu.getClientRects().length) menu.focus({ preventScroll: true })
    }
  }, [mobileOpen])

  return (
    <aside className="sidebar" aria-label="应用导航">
      <Link
        className="sidebar-logo"
        href="/practice"
        prefetch
        aria-label={`返回 ${BRAND_NAME} 首页`}
        title={BRAND_NAME}
      >
        <BrandLogo size="md" showName />
      </Link>

      <button
        ref={menuRef}
        className="sidebar-mobile-menu"
        type="button"
        aria-label={mobileOpen ? '关闭主导航' : '打开主导航'}
        aria-expanded={mobileOpen}
        aria-controls="mobile-main-navigation"
        onClick={() => setMobileOpen((value) => !value)}
      >
        <MaterialIcon name={mobileOpen ? 'close' : 'menu'} size={24} />
      </button>

      <nav className="sidebar-nav" aria-label="主要页面" onKeyDown={handleRovingNavKeyDown}>
        {mainItems.map((item) => (
          <Link
            key={item.id}
            className={`sidebar-link ${activeId === item.id ? 'is-active' : ''}`}
            href={item.href}
            prefetch={item.prefetch}
            aria-label={item.label}
            aria-current={activeId === item.id ? 'page' : undefined}
          >
            <MaterialIcon name={item.icon} filled={activeId === item.id} />
            <span>{item.label}</span>
          </Link>
        ))}
      </nav>

      <div className="sidebar-bottom">
        <div className={`netwatch-status ${online ? 'is-online' : 'is-offline'}`} role="status">
          <span />
          <div>
            <strong>网络状态</strong>
            <small>{online ? '已连接' : '连接中断'}</small>
          </div>
        </div>

        <nav className="sidebar-support-nav" aria-label="支持与法律页面" onKeyDown={handleRovingNavKeyDown}>
          {supportItems.map((item) => (
            <Link
              key={item.id}
              className={`sidebar-link sidebar-link-small ${activeId === item.id ? 'is-active' : ''}`}
              href={item.href}
              prefetch={item.prefetch}
              aria-label={item.label}
              aria-current={activeId === item.id ? 'page' : undefined}
            >
              <MaterialIcon name={item.icon} filled={activeId === item.id} size={20} />
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>

        <p className="sidebar-copyright">© 2026 {BRAND_NAME}</p>
      </div>

      {mobileOpen ? createPortal(
        <>
          <button
            className="sidebar-mobile-backdrop"
            type="button"
            tabIndex={-1}
            aria-label="关闭主导航"
            onClick={() => setMobileOpen(false)}
          />
          <div
            ref={drawerRef}
            id="mobile-main-navigation"
            className="sidebar-mobile-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mobile-navigation-title"
          >
            <div className="sidebar-mobile-drawer-heading">
              <h2 id="mobile-navigation-title">前往页面</h2>
              <button ref={closeRef} type="button" aria-label="关闭主导航" onClick={() => setMobileOpen(false)}>
                <MaterialIcon name="close" size={22} />
              </button>
            </div>
            <nav aria-label="移动端主要页面">
              {mainItems.map((item) => (
                <Link
                  key={item.id}
                  className={`sidebar-link ${activeId === item.id ? 'is-active' : ''}`}
                  href={item.href}
                  prefetch={item.prefetch}
                  aria-label={item.label}
                  aria-current={activeId === item.id ? 'page' : undefined}
                  onClick={() => setMobileOpen(false)}
                >
                  <MaterialIcon name={item.icon} filled={activeId === item.id} />
                  <span>{item.label}</span>
                </Link>
              ))}
            </nav>
            <nav className="sidebar-mobile-support" aria-label="移动端支持与法律页面">
              {supportItems.map((item) => (
                <Link
                  key={item.id}
                  className={`sidebar-link sidebar-link-small ${activeId === item.id ? 'is-active' : ''}`}
                  href={item.href}
                  prefetch={item.prefetch}
                  aria-label={item.label}
                  aria-current={activeId === item.id ? 'page' : undefined}
                  onClick={() => setMobileOpen(false)}
                >
                  <MaterialIcon name={item.icon} filled={activeId === item.id} size={20} />
                  <span>{item.label}</span>
                </Link>
              ))}
            </nav>
          </div>
        </>,
        document.body
      ) : null}
    </aside>
  )
}
