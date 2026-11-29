import type { ReactNode } from 'react'
import Link from 'next/link'
import { BrandLogo } from '@/components/BrandLogo'
import { PageFrame } from '@/components/ui/layout'

export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="auth-page ds-auth">
      <PageFrame width="form" className="ds-stack">
        <Link href="/" prefetch={false} className="ds-auth-brand ds-inline-link" aria-label="空与梦首页">
          <BrandLogo size="sm" showName />
        </Link>
        <div className="ds-panel ds-inset ds-stack">
          {children}
        </div>
      </PageFrame>
    </div>
  )
}
