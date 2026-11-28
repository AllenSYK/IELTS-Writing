'use client'

import { SWRConfig, type SWRConfiguration } from 'swr'
import { useState, type ReactNode } from 'react'
import { fetchJson } from '@/lib/api/client'
import { subscribeToBrowserRecovery } from '@/lib/browser-recovery'

const recoveryConfig: SWRConfiguration = {
  fetcher: fetchJson,
  revalidateOnFocus: false,
  revalidateOnReconnect: false,
  shouldRetryOnError: false,
  dedupingInterval: 5000,
  focusThrottleInterval: 10000,
  isOnline: () => navigator.onLine,
  initReconnect: subscribeToBrowserRecovery
}

export function SWRProvider({ children }: { children: ReactNode }) {
  const [cache] = useState(() => new Map())
  return <SWRConfig value={{ ...recoveryConfig, provider: () => cache }}>{children}</SWRConfig>
}
