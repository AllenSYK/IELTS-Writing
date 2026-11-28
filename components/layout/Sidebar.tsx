'use client'

import Link from 'next/link'
import { BookOpen, CalendarDays, ChartNoAxesCombined, CircleHelp, ClipboardCheck, Crown, History, PencilLine } from 'lucide-react'
import { BrandLogo } from '@/components/BrandLogo'
import { UsageRing } from '@/components/ui/controls'
import { handleRovingNavKeyDown } from '@/components/interaction-system'
import type { RefObject } from 'react'

const mainItems = [
  { id: 'ielts', href: '/practice', label: '写作练习', Icon: PencilLine, prefetch: true },
  { href: '/ielts/past-papers', label: '雅思真题', Icon: BookOpen, prefetch: true },
  { href: '/study-plan', label: '学习规划', Icon: CalendarDays, prefetch: true },
  { href: '/study-plan/errors', label: '错题本', Icon: ClipboardCheck, prefetch: true },
  { href: '/history', label: '历史记录', Icon: History, prefetch: true },
  { href: '/analytics', label: '学习分析', Icon: ChartNoAxesCombined, prefetch: true }
]

const bottomItems = [
  { href: '/support', label: '帮助与反馈', Icon: CircleHelp, prefetch: false },
  { id: 'home', href: '/billing', label: '会员中心', Icon: Crown, prefetch: false }
]

function currentHref(pathname: string) {
  if (pathname === '/settings' || pathname === '/dashboard') return '/billing'
  if (pathname.startsWith('/result')) return '/practice'
  return [...mainItems, ...bottomItems].reverse().find(({ href }) => pathname === href || pathname.startsWith(href + '/'))?.href
}

export function SidebarLinks({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  const active = currentHref(pathname)
  function links(items: typeof mainItems) {
    return items.map((item) => {
      const { href, label, Icon } = item
      return <Link key={href} href={href} prefetch={item.prefetch} className={`sidebar-link${active === href ? ' is-active' : ''}`}
        aria-current={active === href ? 'page' : undefined} onClick={onNavigate}>
        <Icon size={18} aria-hidden="true" />
        <span>{label}</span>
      </Link>
    })
  }

  return (
    <>
      <nav className="sidebar-nav" aria-label="主要页面" onKeyDown={handleRovingNavKeyDown}>{links(mainItems)}</nav>
      <div className="sidebar-bottom">
        <nav aria-label="帮助和会员" onKeyDown={handleRovingNavKeyDown}>{links(bottomItems)}</nav>
        <Link href="/billing" prefetch={false} className="sidebar-link sidebar-usage" onClick={onNavigate}>
          <UsageRing label="暂无可显示的会员额度" />
          <span>会员额度 <small>暂无</small></span>
        </Link>
      </div>
    </>
  )
}

export function Sidebar({ pathname, expanded, sidebarRef }: {
  pathname: string
  expanded: boolean
  sidebarRef: RefObject<HTMLElement | null>
}) {
  return (
    <aside ref={sidebarRef} id="desktop-main-navigation" className="sidebar" aria-label="应用导航" inert={!expanded}>
      <Link className="sidebar-logo" href="/practice" prefetch={false} aria-label="返回写作练习"><BrandLogo size="md" showName /></Link>
      <SidebarLinks pathname={pathname} />
    </aside>
  )
}
