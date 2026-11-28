'use client'

import { useLayoutEffect, type RefObject } from 'react'
import { useAuth } from '@/components/auth/UserSessionProvider'
import { routeStateKey } from '@/lib/use-route-state'

export function useWorkspaceScroll(content: RefObject<HTMLDivElement | null>, pathname: string) {
  const { userId } = useAuth()
  useLayoutEffect(() => {
    const container = content.current
    if (!container) return
    let key: string | null = null
    let saved = 0
    try {
      if (userId) key = routeStateKey(userId, pathname + window.location.search, 'scroll')
      saved = key ? Number(window.sessionStorage.getItem(key)) || 0 : 0
    } catch {
      // Storage can be denied by browser settings.
    }
    const node = container
    node.scrollTo({ top: saved, left: 0, behavior: 'instant' })
    let pending = saved > node.scrollTop
    const observer = new ResizeObserver(() => {
      if (!pending) return
      node.scrollTo({ top: saved, left: 0, behavior: 'instant' })
      if (node.scrollTop >= saved) stopWaiting()
    })
    function stopWaiting() {
      pending = false
      observer.disconnect()
    }
    function write() {
      if (!key || pending) return
      try { window.sessionStorage.setItem(key, String(node.scrollTop)) } catch {}
    }
    if (pending && node.firstElementChild) observer.observe(node.firstElementChild)
    node.addEventListener('scroll', write, { passive: true })
    node.addEventListener('wheel', stopWaiting, { passive: true })
    node.addEventListener('touchstart', stopWaiting, { passive: true })
    node.addEventListener('keydown', stopWaiting)
    return () => {
      observer.disconnect()
      node.removeEventListener('scroll', write)
      node.removeEventListener('wheel', stopWaiting)
      node.removeEventListener('touchstart', stopWaiting)
      node.removeEventListener('keydown', stopWaiting)
    }
  }, [content, pathname, userId])
}
