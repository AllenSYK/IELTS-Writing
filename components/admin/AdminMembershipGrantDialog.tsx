'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { Gift, Loader2, Search } from 'lucide-react'
import { CenteredDialog } from '@/components/ui/CenteredDialog'
import { useDebouncedValue } from '@/components/interaction-system'
import { adminJsonFetcher } from '@/lib/admin/fetch-json'
import { formatAdminDate } from '@/components/admin/AdminUI'

type Target = { id: string; accountLabel: string; role: string; bannedUntil: string | null; licenseStatus: string; licenseExpiresAt: string | null }

export function AdminMembershipGrantDialog({ initialUser, initialSearch = '', onClose, onGranted }: {
  initialUser?: Target
  initialSearch?: string
  onClose: () => void
  onGranted: () => void
}) {
  const [search, setSearch] = useState(initialSearch)
  const debouncedSearch = useDebouncedValue(search, 320)
  const [target, setTarget] = useState<Target | null>(initialUser || null)
  const [days, setDays] = useState('30')
  const [grantKind, setGrantKind] = useState<'manual' | 'gift'>('manual')
  const [reason, setReason] = useState('')
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [openedAt] = useState(Date.now)
  const { data, error: searchError, isLoading } = useSWR<{ users: Target[]; truncated?: boolean }>(!initialUser && debouncedSearch.trim()
    ? `/api/admin/users?${new URLSearchParams({ search: debouncedSearch.trim(), pageSize: '20' })}` : null, adminJsonFetcher)

  const blocked = (user: Target) => user.role === 'admin' || user.licenseStatus === 'suspended'
    || Boolean(user.bannedUntil && Date.parse(user.bannedUntil) > openedAt)
  const validDays = Number.isInteger(Number(days)) && Number(days) >= 1 && Number(days) <= 3650

  function changed() {
    setRequestId(crypto.randomUUID())
    setError('')
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!target || !validDays || reason.trim().length < 2 || blocked(target) || busy) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/admin/memberships', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: target.id, days: Number(days), reason: reason.trim(), requestId, grantKind }) })
      const result = await response.json().catch(() => ({}))
      if (!response.ok || !result.success) throw new Error(result.message || '赋予失败，请稍后重试。')
      setSuccess(`已为 ${target.accountLabel} 增加 ${days} 天会员权益，到期时间：${formatAdminDate(result.entitlement.expiresAt)}。`)
      onGranted()
    } catch (caught) {
      // Keep this request ID for network retries: a successful but lost response
      // must not result in another grant.
      setError(caught instanceof Error ? caught.message : '赋予失败，请稍后重试。')
    } finally { setBusy(false) }
  }

  return <CenteredDialog open title="赋予会员权益" description="直接为用户增加会员时长，保留已有有效期。" className="admin-detail-dialog" onClose={() => { if (!busy) onClose() }}>
    {success ? <div className="admin-detail-stack"><p role="status">{success}</p><button className="admin-primary-button" type="button" onClick={onClose}>完成</button></div> : <form className="admin-form" onSubmit={(event) => void submit(event)}>
      {!initialUser ? <>
        <label className="admin-field"><span><Search size={14} aria-hidden="true" />搜索用户</span><input value={search} disabled={busy} onChange={(event) => { setSearch(event.target.value); setTarget(null); changed() }} placeholder="输入邮箱或用户 ID" /></label>
        {isLoading ? <p role="status">正在搜索用户…</p> : null}
        {searchError ? <p className="auth-error" role="alert">无法搜索用户，请稍后重试。</p> : null}
        {data ? <label className="admin-field"><span>选择目标账号</span><select required disabled={busy} value={data.users.some((user) => user.id === target?.id) ? target?.id || '' : ''} onChange={(event) => { setTarget(data.users.find((user) => user.id === event.target.value) || null); changed() }}>
          <option value="">{data.users.length ? '请选择用户' : '未找到用户'}</option>
          {data.users.map((user) => <option key={user.id} value={user.id} disabled={blocked(user)}>{user.accountLabel}{blocked(user) ? '（管理员或已禁用）' : ''}</option>)}
        </select><small>最多显示20个匹配账号，请输入完整邮箱或用户 ID。</small></label> : null}
      </> : null}
      {target ? <div className="admin-selection-bar"><span>目标账号：{target.accountLabel}<br />用户 ID：{target.id}<br />当前到期：{formatAdminDate(target.licenseExpiresAt, '尚未开通')}</span></div> : null}
      <label className="admin-field"><span>增加会员天数</span><input type="number" required min={1} max={3650} step={1} value={days} disabled={busy} onChange={(event) => { setDays(event.target.value); changed() }} /></label>
      <label className="admin-field"><span>权益来源</span><select value={grantKind} disabled={busy} onChange={(event) => { setGrantKind(event.target.value === 'gift' ? 'gift' : 'manual'); changed() }}>
        <option value="manual">人工开通</option><option value="gift">赠送会员</option>
      </select></label>
      <label className="admin-field"><span>赋予原因</span><textarea required minLength={2} maxLength={500} rows={3} value={reason} disabled={busy} onChange={(event) => { setReason(event.target.value); changed() }} placeholder="例如：活动赠送、服务补偿" /></label>
      <p>已有有效会员会在到期后增加对应天数；未开通或已过期的账号从现在起生效。此操作不收款，已有 Stripe 订阅的续费设置保持原状。</p>
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
      <button className="admin-primary-button" type="submit" disabled={busy || !target || blocked(target) || !validDays || reason.trim().length < 2}>
        {busy ? <Loader2 size={16} className="admin-spin" aria-hidden="true" /> : <Gift size={16} aria-hidden="true" />}{busy ? '正在赋予…' : `赋予 ${validDays ? days : ''} 天会员权益`}
      </button>
    </form>}
  </CenteredDialog>
}
