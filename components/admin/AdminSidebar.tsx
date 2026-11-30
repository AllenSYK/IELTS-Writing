'use client'

import { useSyncExternalStore, type RefObject } from 'react'
import { Drawer } from '@/components/ui/overlays'
import { usePathname } from 'next/navigation'
import {
  BrainCircuit,
  CreditCard,
  BookOpen,
  Database,
  FileText,
  KeyRound,
  LayoutDashboard,
  Link2,
  Megaphone,
  Ticket,
  Activity,
  MessageSquareText,
  Settings,
  UsersRound
} from 'lucide-react'
import { BrandLogo } from '@/components/BrandLogo'
import { BRAND_NAME } from '@/lib/brand'
import { AdminPreviewCookieName } from '@/lib/auth/route-access'
import { AdminLogoutButton } from './AdminLogoutButton'

const navigation = [
  {
    label: '工作台',
    items: [
      { href: '/admin', label: '总览', icon: LayoutDashboard, exact: true }
    ]
  },
  {
    label: '业务管理',
    items: [
      { href: '/admin/memberships', label: '会员管理', icon: CreditCard },
      { href: '/admin/licenses', label: '历史权益', icon: KeyRound },
      { href: '/admin/bindings', label: '历史邮箱绑定', icon: Link2 },
      { href: '/admin/users', label: '用户管理', icon: UsersRound },
      { href: '/admin/past-papers', label: '真题题库', icon: FileText },
      { href: '/admin/question-pool', label: '共享题库', icon: Database },
      { href: '/admin/learning', label: '学习与专项诊断', icon: Activity },
      { href: '/admin/invitations', label: '邀请与奖励', icon: Ticket },
      { href: '/admin/feedback', label: '用户反馈', icon: MessageSquareText }
    ]
  },
  {
    label: '系统',
    items: [
      { href: '/admin/announcements', label: '全站公告', icon: Megaphone },
      { href: '/admin/models', label: '模型配置', icon: BrainCircuit },
      { href: '/admin/settings', label: '系统设置', icon: Settings }
    ]
  }
]

const drawerQuery = '(max-width: 1080px)'
function subscribeToDrawerViewport(notify: () => void) {
  const query = matchMedia(drawerQuery)
  query.addEventListener('change', notify)
  return () => query.removeEventListener('change', notify)
}

export function AdminSidebar({
  open,
  adminEmail,
  triggerRef,
  onClose
}: {
  open: boolean
  adminEmail?: string
  triggerRef: RefObject<HTMLButtonElement | null>
  onClose: () => void
}) {
  const pathname = usePathname()

  const drawerViewport = useSyncExternalStore(subscribeToDrawerViewport, () => matchMedia(drawerQuery).matches, () => false)

  const content = <>
        <div className="admin-sidebar-brand">
          <a className="admin-sidebar-brand-link" href="/admin" aria-label={`返回 ${BRAND_NAME} 管理中心`} title={BRAND_NAME}>
            <BrandLogo size="md" showName />
            <span className="admin-sidebar-context">管理中心</span>
          </a>
        </div>

        <nav className="admin-sidebar-nav" aria-label="管理后台页面">
          {navigation.map((section) => (
            <div className="admin-sidebar-group" key={section.label}>
              <span className="admin-sidebar-group-label">{section.label}</span>
              {section.items.map((item) => {
                const active = 'exact' in item && item.exact ? pathname === item.href : pathname.startsWith(item.href)
                const Icon = item.icon
                return (
                  <a
                    key={item.href}
                    className={`admin-sidebar-item ${active ? 'is-active' : ''}`}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                  >
                    <Icon className="ui-nav-icon" size={18} aria-hidden="true" />
                    <span>{item.label}</span>
                  </a>
                )
              })}
            </div>
          ))}
        </nav>

        <div className="admin-sidebar-bottom">
          <button
            className="admin-user-card"
            type="button"
            onClick={() => {
              document.cookie = `${AdminPreviewCookieName}=1; path=/; max-age=1800; SameSite=Lax`
              window.location.assign('/practice')
            }}
          >
            <span className="admin-user-avatar">{(adminEmail || 'A').slice(0, 1).toUpperCase()}</span>
            <span>
              <strong>{adminEmail || '管理员账号'}</strong>
              <small>用户端预览</small>
            </span>
            <BookOpen size={17} aria-hidden="true" />
          </button>
          <AdminLogoutButton />
        </div>
  </>

  return <>
    <aside className="admin-sidebar" aria-label="管理后台导航">{content}</aside>
    <Drawer id="admin-mobile-navigation" title="管理后台导航" open={open && drawerViewport} triggerRef={triggerRef} onClose={onClose}>
      {content}
    </Drawer>
  </>
}
