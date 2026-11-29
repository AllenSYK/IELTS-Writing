'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useAuth } from '@/components/auth/UserSessionProvider'
import { Button } from '@/components/ui/controls'
import { Dialog } from '@/components/ui/overlays'
import { fetchJson } from '@/lib/api/client'
import { isAnnouncementPage, type SiteAnnouncement } from '@/lib/site-announcement'
import styles from './announcement.module.css'

export function AnnouncementReader() {
  const pathname = usePathname()
  const { userId } = useAuth()
  const safe = isAnnouncementPage(pathname)
  const current = useRef<{ userId: string; request: Promise<SiteAnnouncement | null> } | null>(null)
  const [visible, setVisible] = useState<{ userId: string; item: SiteAnnouncement } | null>(null)
  const [round, setRound] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const announcement = safe && visible?.userId === userId ? visible?.item : null

  useEffect(() => {
    if (!safe || !userId) return
    const accountId = userId
    let active = true
    function read() {
      if (!active || document.hidden || window.location.pathname !== pathname || window.location.search
        || document.querySelector('dialog[open]')) return
      if (current.current?.userId !== userId) {
        current.current = {
          userId: accountId,
          request: fetchJson<{ announcement: SiteAnnouncement | null }>('/api/user/announcements', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, timeoutMs: 8000,
            body: JSON.stringify({ action: 'claim', pathname })
          }).then(({ announcement }) => announcement)
        }
      }
      const check = current.current
      void check.request.then((item) => {
        if (item && active && !document.hidden && window.location.pathname === pathname
          && !document.querySelector('dialog[open]')) setVisible({ userId: check.userId, item })
      }).catch(() => {
        if (current.current === check) current.current = null
      })
    }
    read()
    document.addEventListener('visibilitychange', read)
    document.addEventListener('close', read, true)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', read)
      document.removeEventListener('close', read, true)
    }
  }, [pathname, round, safe, userId])

  async function acknowledge(read: boolean) {
    if (!announcement || saving || !userId) return
    setSaving(true)
    setError('')
    try {
      await fetchJson('/api/user/announcements', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, timeoutMs: 8000,
        body: JSON.stringify({ action: 'ack', id: announcement.id, version: announcement.version, read })
      })
      if (current.current?.userId === userId) current.current = null
      setRound((value) => value + 1)
      setVisible((open) => open?.userId === userId ? null : open)
    } catch {
      setError('关闭状态暂时无法保存，请重试。')
    } finally {
      setSaving(false)
    }
  }

  if (!announcement) return null
  return <Dialog open title={announcement.title} closeLabel="关闭公告" closeDisabled={saving} dismissOnBackdrop={false}
    onClose={() => void acknowledge(false)}
    footer={<Button variant="primary" disabled={saving} onClick={() => void acknowledge(true)}>{saving ? '正在保存…' : '知道了'}</Button>}>
    <p className={styles.content}>{announcement.content}</p>
    {error && <p role="alert">{error}</p>}
  </Dialog>
}
