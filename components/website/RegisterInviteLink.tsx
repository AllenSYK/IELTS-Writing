'use client'

import Link from 'next/link'
import { useSyncExternalStore, type ReactNode } from 'react'

function subscribeLocation(callback: () => void) {
  window.addEventListener('popstate', callback)
  return () => window.removeEventListener('popstate', callback)
}

function readRegisterHref() {
  const code = new URLSearchParams(window.location.search).get('invite')?.trim()
  return code ? `/register?invite=${encodeURIComponent(code.toUpperCase())}` : '/register'
}

export function RegisterInviteLink({
  className,
  children
}: {
  className?: string
  children: ReactNode
}) {
  const href = useSyncExternalStore(subscribeLocation, readRegisterHref, () => '/register')

  return (
    <Link className={className} href={href} prefetch={false}>
      {children}
    </Link>
  )
}
