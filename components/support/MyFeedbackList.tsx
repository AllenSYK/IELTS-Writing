'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { GlassPanel } from '@/components/app-ui'
import { useUserSession } from '@/components/auth/UserSessionProvider'
import { Button } from '@/components/ui/controls'
import { feedbackStatusLabels, type FeedbackStatus } from '@/lib/feedback-thread'
import { FeedbackThread } from './FeedbackThread'
import styles from './feedback-thread.module.css'

type FeedbackProgressItem = {
  id: string
  displayId: string
  subject: string
  status: FeedbackStatus
  createdAt: string
}

async function loadFeedback([url]: [string, string, number]): Promise<{ items: FeedbackProgressItem[] }> {
  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) throw new Error('反馈进度读取失败。')
  return response.json()
}

export function MyFeedbackList({ refreshToken = 0 }: { refreshToken?: number }) {
  const { userId } = useUserSession()
  if (!userId) return null
  return <FeedbackList key={userId} userId={userId} refreshToken={refreshToken} />
}

function FeedbackList({ userId, refreshToken }: { userId: string; refreshToken: number }) {
  const { data, error, isValidating, mutate } = useSWR(['/api/support/feedback?limit=10', userId, refreshToken] as
    [string, string, number], loadFeedback)
  const [expanded, setExpanded] = useState<string | null>(null)

  return <GlassPanel className="settings-section">
    <div className="settings-section-header">
      <h2 className="ui-title-md">我的反馈</h2>
      <Button variant="quiet" onClick={() => void mutate()} disabled={isValidating}>
        {isValidating ? '刷新中…' : '刷新'}
      </Button>
    </div>
    {error && <p role="alert">反馈进度读取失败，请重试。</p>}
    {!error && !data && <p role="status">正在读取反馈进度…</p>}
    {data?.items.length === 0 && <p className="ui-body-md">暂无反馈记录。</p>}
    {data?.items.length ? <ul className={styles.tickets}>
      {data.items.map((item) => <li key={item.id}>
        <Button variant="quiet" aria-expanded={expanded === item.id} aria-controls={`feedback-${item.id}`}
          onClick={() => setExpanded(expanded === item.id ? null : item.id)}>
          {item.subject} · {feedbackStatusLabels[item.status]}
        </Button>
        <div id={`feedback-${item.id}`} hidden={expanded !== item.id}>
          {expanded === item.id && <>
            <p className={styles.ticketId}>{item.displayId}</p>
            <FeedbackThread id={item.id} userId={userId} onUpdate={() => void mutate()} />
          </>}
        </div>
      </li>)}
    </ul> : null}
  </GlassPanel>
}
