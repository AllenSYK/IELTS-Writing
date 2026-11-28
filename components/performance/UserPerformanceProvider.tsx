'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { useSWRConfig } from 'swr'
import { useAuth } from '@/components/auth/UserSessionProvider'
import { clearUserRouteMemoryCaches } from '@/lib/user-route-cache'

export function UserPerformanceProvider({ children }: { children: ReactNode }) {
  const { userId } = useAuth()
  const { mutate } = useSWRConfig()
  const prevUserIdRef = useRef(userId)

  useEffect(() => {
    const previousUserId = prevUserIdRef.current
    if (previousUserId === userId) return

    if (previousUserId) {
      clearUserRouteMemoryCaches(previousUserId)
      void mutate((key) => Array.isArray(key) && key.includes(previousUserId), undefined, { revalidate: false })
    }
    prevUserIdRef.current = userId
  }, [mutate, userId])

  return children
}
