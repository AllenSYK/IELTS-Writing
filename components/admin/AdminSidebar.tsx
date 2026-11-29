'use client'

import { usePathname } from 'next/navigation'
import {
  BrainCircuit,
  CreditCard,
  BookOpen,
  FileText,
  KeyRound,
  LayoutDashboard,
  Link2,
  Megaphone,
  Ticket,
  Activity,
  MessageSquareText,
  Settings,
  UsersRound,
  X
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

export function AdminSidebar({
  open,
  adminEmail,
  onClose
}: {
  open: boolean
  adminEmail?: string
  onClose: () => void
}) {
  const pathname = usePathname()

  return (
    <>
      <button
        className={`admin-sidebar-backdrop ${open ? 'is-visible' : ''}`}
        type="button"
        aria-label="关闭导航"
        onClick={onClose}
      />
      <aside className={`admin-sidebar ${open ? 'is-open' : ''}`} aria-label="管理后台导航">
        <div className="admin-sidebar-brand">
          <a className="admin-sidebar-brand-link" href="/admin" aria-label={`返回 ${BRAND_NAME} 管理中心`} title={BRAND_NAME}>
            <BrandLogo size="md" showName />
            <span className="admin-sidebar-context">管理中心</span>
          </a>
          <button className="admin-icon-button admin-sidebar-close" type="button" aria-label="关闭导航" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <nav className="admin-sidebar-nav">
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
                    <Icon size={19} aria-hidden="true" />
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
      </aside>
    </>
  )
}
