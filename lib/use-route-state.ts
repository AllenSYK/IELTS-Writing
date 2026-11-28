'use client'

import { useCallback, useMemo, useState, useSyncExternalStore, type SetStateAction } from 'react'
import { UserStorageSeparator } from './user-storage'

const routeStateChanged = 'ielts:route-state-changed'

export function routeStateKey(userId: string, route: string, name: string) {
  return `ielts-writing-route-state-v1:${route}:${name}${UserStorageSeparator}${userId}`
}

function read(key: string | null) {
  try {
    return key ? window.sessionStorage.getItem(key) : null
  } catch {
    return null
  }
}

function decode<T>(stored: string | null, fallback: T): T {
  try {
    return stored === null ? fallback : JSON.parse(stored) as T
  } catch {
    return fallback
  }
}

export function useRouteState<T>(userId: string | null, route: string, name: string, fallback: T) {
  const key = userId ? routeStateKey(userId, route, name) : null
  const subscribe = useCallback((notify: () => void) => {
    function onChange(event: Event) {
      if ((event as CustomEvent).detail === key) notify()
    }
    window.addEventListener(routeStateChanged, onChange)
    return () => window.removeEventListener(routeStateChanged, onChange)
  }, [key])
  const snapshot = useSyncExternalStore(subscribe, () => read(key), () => null)
  const [local, setLocal] = useState<{ key: string | null; value: T }>()
  const value = useMemo(() => local?.key === key ? local.value : decode(snapshot, fallback), [fallback, key, local, snapshot])
  const setValue = useCallback((update: SetStateAction<T>) => {
    const next = typeof update === 'function' ? (update as (current: T) => T)(decode(read(key), value)) : update
    if (key) {
      try {
        window.sessionStorage.setItem(key, JSON.stringify(next))
        window.dispatchEvent(new CustomEvent(routeStateChanged, { detail: key }))
        return
      } catch {
        // Keep this mount usable when session storage is unavailable.
      }
    }
    setLocal({ key, value: next })
  }, [key, value])
  return [value, setValue] as const
}
