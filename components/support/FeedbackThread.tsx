'use client'

import { useRef, useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { Button, Select, Textarea } from '@/components/ui/controls'
import { feedbackStatuses, feedbackStatusLabels, type FeedbackStatus, type FeedbackThreadData } from '@/lib/feedback-thread'
import styles from './feedback-thread.module.css'

const dateTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })

async function getThread([url]: [string, string]): Promise<FeedbackThreadData> {
  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) throw new Error('无法加载处理记录。')
  return response.json()
}

export function FeedbackThread({ id, userId, admin = false, onUpdate }: {
  id: string
  userId: string
  admin?: boolean
  onUpdate?: (status: FeedbackStatus) => void
}) {
  const url = `/api/${admin ? 'admin' : 'support'}/feedback/${id}/thread`
  const { data, error, mutate } = useSWR([url, userId] as [string, string], getThread)
  const [message, setMessage] = useState('')
  const [status, setStatus] = useState<FeedbackStatus | ''>('')
  const [busy, setBusy] = useState(false)
  const [notification, setNotification] = useState<{ text: string; error: boolean }>()
  const pending = useRef<{ key: string; id: string } | undefined>(undefined)
  const ticket = data?.ticket
  const replyAllowed = Boolean(ticket && (admin || !['resolved', 'closed'].includes(ticket.status)))

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = message.trim()
    if (busy || (!text && !status)) return
    const key = JSON.stringify([text, status])
    if (pending.current?.key !== key) pending.current = { key, id: crypto.randomUUID() }
    setBusy(true)
    setNotification(undefined)
    try {
      const response = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventId: pending.current.id, message: text || undefined, status: status || undefined })
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.message || '发送失败。')
      pending.current = undefined
      setMessage('')
      setStatus('')
      setNotification({ text: text ? '回复已发送。' : '状态已更新。', error: false })
      onUpdate?.(body.status)
      void mutate()
    } catch (failure) {
      setNotification({ text: failure instanceof Error ? failure.message : '发送失败。', error: true })
    } finally { setBusy(false) }
  }

  if (error) return <p role="alert">无法加载处理记录。 <Button variant="quiet" onClick={() => void mutate()}>重试</Button></p>
  if (!ticket || !data) return <p role="status">正在加载处理记录…</p>

  return <section className={styles.thread} aria-label="处理时间线">
    <h3>处理时间线</h3>
    <ol>
      <li>
        <strong>用户提交</strong> <time dateTime={ticket.created_at}>{dateTime.format(new Date(ticket.created_at))}</time>
        <p>{ticket.message}</p>
      </li>
      {ticket.resolution_note && <li>
        <strong>此前的客服回复</strong> {ticket.handled_at && <time dateTime={ticket.handled_at}>{dateTime.format(new Date(ticket.handled_at))}</time>}
        <p>{ticket.resolution_note}</p>
      </li>}
      {data.events.map((entry) => <li key={entry.id}>
        <strong>{entry.actor_role === 'admin' ? '客服' : '用户'}</strong> <time dateTime={entry.created_at}>{dateTime.format(new Date(entry.created_at))}</time>
        {entry.status && <span className={styles.status}>{feedbackStatusLabels[entry.status]}</span>}
        {entry.message && <p>{entry.message}</p>}
      </li>)}
    </ol>
    {replyAllowed && <form onSubmit={submit} className={styles.form}>
      <label>回复<Textarea rows={3} required={!admin || status === 'awaiting_user'} maxLength={4000} value={message}
        disabled={busy} onChange={(event) => setMessage(event.target.value)} /></label>
      {admin && <label>处理状态<Select value={status} disabled={busy} onChange={(event) => setStatus(event.target.value as FeedbackStatus | '')}>
        <option value="">保持{feedbackStatusLabels[ticket.status]}</option>
        {feedbackStatuses.filter((value) => value !== ticket.status).map((value) =>
          <option key={value} value={value}>{feedbackStatusLabels[value]}</option>)}
      </Select></label>}
      <div><Button type="submit" variant="primary" disabled={busy || (!message.trim() && !status)}>
        {busy ? '正在保存…' : message.trim() ? '发送回复' : '更新状态'}
      </Button></div>
    </form>}
    {notification && <p role={notification.error ? 'alert' : 'status'}>{notification.text}</p>}
  </section>
}
