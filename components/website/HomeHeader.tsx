'use client'

import Link from 'next/link'
import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { BrandLogo } from '@/components/BrandLogo'
import { useUserSession } from '@/components/auth/UserSessionProvider'
import { WebsiteTheme } from '@/components/website/WebsiteTheme'
import { BRAND_NAME } from '@/lib/brand'
import styles from '@/app/website.module.css'

const NAV_ITEMS = [
  { href: '#demo', label: '交互工作台', external: false },
  { href: '#modes', label: '写作模式', external: false },
  { href: '/pricing', label: '会员方案', external: true },
  { href: '#faq', label: '常见问题', external: false }
] as const

function subscribeLocation(callback: () => void) {
  window.addEventListener('popstate', callback)
  return () => window.removeEventListener('popstate', callback)
}

function readInviteCode() {
  const code = new URLSearchParams(window.location.search).get('invite')?.trim()
  return code ? code.toUpperCase() : null
}

export function HomeHeader() {
  const { status } = useUserSession()
  const sentinelRef = useRef<HTMLDivElement>(null)
  const [stuck, setStuck] = useState(false)
  const inviteCode = useSyncExternalStore(subscribeLocation, readInviteCode, () => null)

  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!sentinel || typeof IntersectionObserver === 'undefined') return
    if (typeof CSS !== 'undefined' && CSS.supports('container-type', 'scroll-state')) return

    const scrollRoot = sentinel.closest('.app-route-root')
    const observer = new IntersectionObserver(
      ([entry]) => {
        setStuck(!entry.isIntersecting)
      },
      { root: scrollRoot instanceof HTMLElement ? scrollRoot : null, threshold: [0, 1] }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [])

  const registerHref = inviteCode
    ? `/register?invite=${encodeURIComponent(inviteCode)}`
    : '/register'

  return (
    <>
      <div ref={sentinelRef} className={styles.headerSentinel} aria-hidden="true" />
      <div className={styles.headerStickyShell} data-stuck={stuck ? 'true' : undefined}>
        <header className={styles.header}>
          <div className={styles.headerInner}>
            <Link href="/" prefetch={false} className={styles.brand} aria-current="page">
              <Suspense fallback={<span className="brand-logo brand-logo-sm"><span className="brand-logo-name">{BRAND_NAME}</span></span>}>
                <BrandLogo size="sm" showName />
              </Suspense>
            </Link>

            <nav className={styles.nav} aria-label="官网导航">
              {NAV_ITEMS.map((item) =>
                item.external ? (
                  <Link key={item.href} className={styles.navLink} href={item.href} prefetch={false}>
                    {item.label}
                  </Link>
                ) : (
                  <a key={item.href} className={styles.navLink} href={item.href}>
                    {item.label}
                  </a>
                )
              )}
            </nav>

            <div className={styles.headerActions}>
              <WebsiteTheme />
              {status === 'authenticated' ? (
                <>
                  <Link className={styles.headerQuietAction} href="/billing" prefetch={false}>
                    会员中心
                  </Link>
                  <Link className={styles.headerSolidAction} href="/practice" prefetch={false}>
                    进入写作台
                  </Link>
                </>
              ) : (
                <>
                  <Link className={styles.headerQuietAction} href="/login" prefetch={false}>
                    登录
                  </Link>
                  <Link className={styles.headerSolidAction} href={registerHref} prefetch={false}>
                    注册
                  </Link>
                </>
              )}
            </div>
          </div>
        </header>
      </div>
    </>
  )
}
