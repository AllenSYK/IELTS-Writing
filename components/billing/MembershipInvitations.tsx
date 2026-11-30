'use client'

import { WorkspaceFrame } from '@/components/ui/WorkspaceControls'
import Link from 'next/link'
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import useSWR from 'swr'
import { Button, Input } from '@/components/ui/controls'
import { membershipDate } from '@/lib/billing/membership-offers'
import { readMembershipResponse } from './membership-requests'
import styles from './membership-v2.module.css'

type InvitationRecord = {
  createdAt: string; direction: 'sent' | 'received'; status: keyof typeof labels
  startsAt: string | null; endsAt: string | null; usedPercent: number | null
}
const labels = {
  registered: '已绑定，等待首次有效付费', waiting_activation: '待会员生效或额度开放',
  active: '额度可用', expired: '权益周期已结束', revoked: '已撤回未用奖励', on_hold: '核对中'
}

function CopyField({ label, value, announce }: { label: string; value: string; announce: (message: string) => void }) {
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(value)
      announce(`已复制${label}。`)
    } catch {
      field.current?.select()
      announce(`请手动复制已选中的${label}。`)
    }
  }, [announce, label, value])
  useEffect(() => {
    const target = field.current
    const onCommand = (event: Event) => {
      if ((event as Event & { command?: string }).command === '--copy') void copy()
    }
    target?.addEventListener('command', onCommand)
    return () => target?.removeEventListener('command', onCommand)
  }, [copy])
  return <div className={styles.field}>
    <label htmlFor={id}>{label}</label>
    <div className={styles.actions}>
      <Input id={id} ref={field} className={`${styles.copyField}`} readOnly value={value} />
      <Button variant="secondary" {...({ command: '--copy', commandfor: id })}
        onClick={() => { if (!('CommandEvent' in window)) void copy() }}>复制{label}</Button>
    </div>
  </div>
}

const subscribeToOrigin = () => () => {}
const readOrigin = () => window.location.origin
const emptyOrigin = () => ''

export function MembershipInvitations({ userId }: { userId: string }) {
  const { data, error, mutate } = useSWR<{ code: string; records: InvitationRecord[] }>(['membership-invitations', userId],
    () => fetch('/api/billing/invitations').then(readMembershipResponse<{ code: string; records: InvitationRecord[] }>))
  const origin = useSyncExternalStore(subscribeToOrigin, readOrigin, emptyOrigin)
  const [message, setMessage] = useState('')
  const link = data && origin ? `${origin}/register?invite=${encodeURIComponent(data.code)}` : null

  async function share() {
    if (!link) return
    try {
      if (navigator.share) await navigator.share({ title: '空与梦 IELTS Writing', url: link })
      else {
        await navigator.clipboard.writeText(link)
        setMessage('已复制邀请链接，可以分享。')
      }
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === 'AbortError') return
      setMessage('可在上方复制链接分享。')
    }
  }

  return <WorkspaceFrame width="reading" aria-label="邀请好友">
    <div className={styles.pageStack}>
      <div className={styles.accountHeader}>
        <p className={styles.accountMeta}>好友注册时绑定邀请码，首次有效付款后，双方各获得相当于自身会员 7 天基础预算的额外 AI 额度。</p>
        <Link className="ds-button ds-button--secondary" href="/billing">返回会员中心</Link>
      </div>
    <section className={styles.settingsCard} aria-labelledby="invite-code-title">
      <h2 id="invite-code-title" className="ds-section-title">你的永久邀请码</h2>
      {error ? <div role="alert">暂时无法读取邀请码。 <Button variant="secondary" type="button" onClick={() => void mutate()}>重试</Button></div> : null}
      {!data && !error ? <p>正在读取邀请…</p> : null}
      {data ? <CopyField label="邀请码" value={data.code} announce={setMessage} /> : null}
      {link ? <>
        <CopyField label="邀请链接" value={link} announce={setMessage} />
        <div><Button variant="quiet" onClick={() => void share()}>分享邀请</Button></div>
      </> : null}
      <p role="status">{message}</p>
      <p className={styles.muted}>额外额度在有效会员周期内使用，仍适用短时额度和活动上限。</p>
    </section>
    <section className={styles.settingsCard} aria-labelledby="invite-record-title">
      <h2 id="invite-record-title" className={styles.sectionTitle}>邀请记录</h2>
      {data?.records.length ? <ul className={styles.list}>{data.records.map((record, index) => <li className={styles.line} key={`${record.direction}-${record.createdAt}-${index}`}>
        <div className={styles.row}><strong>{record.direction === 'sent' ? '邀请好友' : '受邀注册'}</strong><span>{labels[record.status]}</span></div>
        <small className={styles.muted}>绑定时间（北京时间）{membershipDate(record.createdAt)}</small>
        {record.endsAt ? <small>额度截止 {membershipDate(record.endsAt)} · 已用 {record.usedPercent ?? 0}%</small> : null}
      </li>)}</ul> : data ? <p className={styles.muted}>暂无邀请记录。</p> : null}
    </section>
    </div>
  </WorkspaceFrame>
}
