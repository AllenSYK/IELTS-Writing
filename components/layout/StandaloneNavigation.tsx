'use client'

import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { AuthBrandHeader } from '@/components/auth/AuthBrandHeader'
import { useUserSession } from '@/components/auth/UserSessionProvider'
import { LogoutButton } from '@/app/dashboard/LogoutButton'

export function StandaloneNavigation() {
  const { userId } = useUserSession()
  return (
    <header className="standalone-navigation">
      <AuthBrandHeader />
      <nav aria-label="返回与账号操作">
        <Link href={userId ? '/billing' : '/pricing'}><ArrowLeft size={15} aria-hidden="true" />返回会员页面</Link>
        {userId ? <LogoutButton /> : <Link href="/login">登录账号</Link>}
      </nav>
    </header>
  )
}
