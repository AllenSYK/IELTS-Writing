'use client'

import type { ReactNode } from 'react'
import { AdminPreviewBanner } from '@/components/admin/AdminPreviewBanner'
import { UserPerformanceProvider } from '@/components/performance/UserPerformanceProvider'
import { UserProfileProvider } from '@/stores/user-profile-store'
import { ShareCardsProvider } from '@/components/sharing/ShareActions'
import { AppShell } from './AppShell'

export function AppRuntime({ children }: { children: ReactNode }) {
  return (
    <UserPerformanceProvider>
      <UserProfileProvider>
        <AdminPreviewBanner />
        <ShareCardsProvider><AppShell>{children}</AppShell></ShareCardsProvider>
      </UserProfileProvider>
    </UserPerformanceProvider>
  )
}
