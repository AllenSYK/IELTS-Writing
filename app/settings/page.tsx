'use client'

import { useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { GlassPanel } from '@/components/app-ui'
import { useUserSession } from '@/components/auth/UserSessionProvider'
import { CenteredDialog } from '@/components/ui/CenteredDialog'
import { clearUserLearningBrowserState } from '@/lib/user-storage'

type Consent = {
  consentType: string
  policyVersion: string
  consentStatus: string
  consentedAt: string | null
  withdrawnAt: string | null
}

const labels: Record<string, string> = {
  cross_border_transfer: '跨境传输',
  privacy_policy: '隐私政策',
  terms: '服务条款',
  minor_guardian: '监护人同意'
}
const confirmation = '删除全部学习记录'

async function request(url: string, method = 'GET', body?: object) {
  const response = await fetch(url, {
    method, cache: 'no-store',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data?.success) throw new Error(data?.message || '操作失败，请重试。')
  return data as { consents?: Consent[]; currentPolicyVersion?: string }
}

export default function SettingsPage() {
  const { userId } = useUserSession()
  const { mutate: mutateCache } = useSWRConfig()
  const { data, error, mutate } = useSWR(userId ? ['privacy-consents', userId] : null, () => request('/api/user/privacy-consents'))
  const [action, setAction] = useState<'delete' | 'withdraw' | 'grant' | null>(null)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const latest = Array.from(new Map((data?.consents ?? []).slice().reverse().map((row) => [row.consentType, row])).values())
  const granted = latest.find((row) => row.consentType === 'cross_border_transfer')?.consentStatus === 'granted'

  function open(next: typeof action) {
    setTyped('')
    setFailure('')
    setMessage('')
    setAction(next)
  }

  async function confirm() {
    if (!action || !userId || busy || (action === 'delete' && typed !== confirmation)) return
    setBusy(true)
    setFailure('')
    try {
      if (action === 'delete') {
        await request('/api/user/learning-data', 'DELETE', { confirmation: typed })
        const localCleared = clearUserLearningBrowserState(userId)
        await mutateCache((key) => Array.isArray(key) && key.includes(userId)
          && ['study-plan', 'writing-records-lightweight-list', 'user-writing-records'].includes(key[0]), undefined, { revalidate: false })
        setMessage(localCleared ? '云端学习记录和此设备上的学习缓存已清除。' : '云端学习记录已删除。此设备的学习缓存需要通过浏览器设置清除。')
      } else {
        const updated = await request('/api/user/privacy-consents', action === 'grant' ? 'POST' : 'PATCH', {
          consentType: 'cross_border_transfer',
          confirmed: true
        })
        await mutate(updated, false)
        setMessage(action === 'grant' ? '已重新授权跨境传输。' : '已撤回跨境传输同意。')
      }
      setAction(null)
    } catch (caught) {
      setFailure(caught instanceof Error ? caught.message : '操作失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="ui-page" data-main-content tabIndex={-1}>
      <section className="result-main studio-settings">
        <header className="studio-page-heading"><h2>管理学习数据</h2></header>
        <GlassPanel level={2} className="settings-privacy-panel">
          <h3 className="ui-title-headline">隐私授权</h3>
          <p>查看授权状态，管理跨境传输同意及学习记录。<a href="/privacy">查看隐私政策</a></p>
          {error ? <p role="alert">{error.message} <button className="ui-secondary-button" type="button" onClick={() => void mutate()}>重试</button></p> : null}
          {!data && !error ? <p role="status">正在读取授权状态…</p> : null}
          {data ? (
            <ul>
              {Object.entries(labels).map(([type, label]) => {
                const consent = latest.find((row) => row.consentType === type)
                return (
                  <li key={type}>
                    <strong>{label} · {consent?.consentStatus === 'granted' ? '已同意' : consent?.consentStatus === 'withdrawn' ? '已撤回' : '暂无记录'}</strong>
                    {consent ? <span> · 版本 {consent.policyVersion}{consent.consentedAt ? ` · 同意于 ${new Date(consent.consentedAt).toLocaleString('zh-CN')}` : ''}{consent.withdrawnAt ? ` · 撤回于 ${new Date(consent.withdrawnAt).toLocaleString('zh-CN')}` : ''}</span> : null}
                  </li>
                )
              })}
            </ul>
          ) : null}
          <div className="settings-data-actions">
            {data ? <button className="ui-secondary-button" type="button" onClick={() => open(granted ? 'withdraw' : 'grant')}>
              {granted ? '撤回跨境传输同意' : '同意跨境传输'}
            </button> : null}
            <button className="ui-secondary-button settings-data-delete" type="button" disabled={!userId} onClick={() => open('delete')}>{confirmation}</button>
          </div>
          <p role="status">{message}</p>
        </GlassPanel>
      </section>
      <CenteredDialog
        open={action !== null}
        title={action === 'delete' ? '确认删除学习记录' : action === 'withdraw' ? '确认撤回跨境传输同意' : '确认跨境传输同意'}
        onClose={() => { if (!busy) open(null) }}
        footer={<>
          <button autoFocus className="ui-secondary-button" type="button" disabled={busy} onClick={() => open(null)}>取消</button>
          <button className={action === 'delete' ? 'danger-action-button' : 'ui-primary-button'} type="button"
            disabled={busy || (action === 'delete' && typed !== confirmation)} onClick={() => void confirm()}>
            {busy ? '处理中…' : action === 'delete' ? '确认永久删除' : '确认'}
          </button>
        </>}
      >
        {action === 'delete' ? <>
          <p>此操作会删除作文、批改报告、云端草稿、上传题目和图片、错题本及学习规划，删除后无法恢复。</p>
          <label>输入「{confirmation}」以确认<input className="ui-input" value={typed} onChange={(event) => setTyped(event.target.value)} /></label>
        </> : action === 'withdraw' ? (
          <p>撤回后，云端保存、AI 批改和依赖 AI 的功能可能受限。你可随时在此页重新授权。</p>
        ) : (
          <p>确认已阅读<a href="/privacy">隐私政策</a>中的跨境传输安排，并同意按其中约定处理相关学习数据。</p>
        )}
        {failure ? <p role="alert">{failure}</p> : null}
      </CenteredDialog>
    </main>
  )
}
