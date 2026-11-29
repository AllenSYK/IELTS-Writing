'use client'

import { AdminPageHeader } from '@/components/admin/AdminPageHeader'
import { Button, Input, Select } from '@/components/ui/controls'
import Link from 'next/link'
import { useId, useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { cnyAmount, membershipDate, membershipNames, qrChannelNames, type MembershipTier, type QrChannel } from '@/lib/billing/membership-offers'
import { readMembershipResponse } from '@/components/billing/membership-requests'
import styles from '@/components/billing/membership-v2.module.css'

const endpoint = '/api/admin/membership-payments'
const states = { all: '全部', processing: '待核验', paid: '已付款', refunded: '已退款', disputed: '争议处理中', charged_back: '已拒付' }
type QrAccount = { id: string; channel: QrChannel; payee: string; account_reference: string }
type Proof = { transaction_id: string; submitted_at: string; delete_after: string; deleted_at: string | null; allow_ocr: boolean }
type Order = {
  id: string; tier: MembershipTier; method: 'stripe' | 'qr'; payment_state: string; amount_minor: number; paid_minor: number | null;
  policy_id: string; memo: string; expires_at: string; created_at: string; payment_method: string | null;
  refunded_minor: number; paid_at: string | null; starts_at: string | null; ends_at: string | null; transaction_id: string | null;
  settlement_currency: string | null; settlement_fee_minor: number | null; settlement_minor: number | null;
  conversion_fee_minor: number | null; exchange_rate: number | null; settlement_reference: string | null; qr_bonus_applied: boolean;
  membership_qr_accounts: QrAccount | null; membership_payment_proofs: Proof | null
}
type Queue = {
  orders: Order[]; hasMore: boolean; accounts: QrAccount[];
  settings: { marketing_wallet_id: string | null; referral_cap: number } | null;
  wallets: { id: string; budget_cny: number; committed_cny: number }[]
}

function post<T>(body: object | FormData) {
  return fetch(endpoint, {
    method: 'POST',
    ...(body instanceof FormData ? { body } : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })
  }).then(readMembershipResponse<T>)
}

function yuanMinor(value: FormDataEntryValue | null) {
  const [yuan, fraction = ''] = String(value).split('.')
  if (!/^\d{1,6}$/.test(yuan) || !/^\d{0,2}$/.test(fraction)) throw new Error('金额最多精确到分。')
  return Number(yuan) * 100 + Number(fraction.padEnd(2, '0'))
}

function StatementForm({ order, onSaved }: { order: Order; onSaved: () => void }) {
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [ocr, setOcr] = useState<Record<string, string | null> | null>(null)
  const refund = order.paid_minor !== null
  const proof = order.membership_payment_proofs
  const fields = [
    ['account', '流水收款账户', 'text'],
    ['transactionId', '流水交易编号', 'text'],
    ['memo', '流水付款备注', 'text'],
    ['paidAt', '流水到账时间（北京时间）', 'datetime-local'],
    ['amount', '实际到账前支付金额（元）', 'text'],
    ['fee', '流水手续费（元）', 'text']
  ] as const

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setMessage('')
    setError('')
    const form = new FormData(event.currentTarget)
    try {
      const base = { orderId: order.id, statementReference: form.get('statementReference'), confirmed: form.get('confirmed') === 'on' }
      const paidAt = String(form.get('paidAt'))
      const paidISO = paidAt.length === 16 ? paidAt + ':00+08:00' : paidAt + '+08:00'
      const payload = refund ? { ...base, action: 'refund', refundedMinor: yuanMinor(form.get('refund')) } : {
        ...base, action: 'confirm', channel: form.get('channel'), currency: form.get('currency'), paidAt: paidISO,
        account: form.get('account'), transactionId: form.get('transactionId'), memo: form.get('memo'),
        amountMinor: yuanMinor(form.get('amount')), feeMinor: yuanMinor(form.get('fee'))
      }
      await post(payload)
      setMessage(refund ? '已记录流水退款。' : '已确认流水并处理会员权益。')
      onSaved()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '核验失败。')
    } finally { setBusy(false) }
  }

  async function recognize() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await post<{ receipt: Record<string, string | null> }>({ action: 'ocr', orderId: order.id })
      setOcr(result.receipt)
    } catch (caught) { setError(caught instanceof Error ? caught.message : '凭证识别失败。') }
    finally { setBusy(false) }
  }

  return <div className={styles.stack}>
    {proof && !proof.deleted_at ? <div className={styles.actions}>
      <a href={endpoint + '?proof=' + encodeURIComponent(order.id)} target="_blank" rel="noreferrer">打开凭证（新窗口）</a>
      {proof.allow_ocr ? <Button type="button" variant="secondary" onClick={() => void recognize()} disabled={busy}>识别截图</Button> : null}
    </div> : null}
    {proof ? <p>用户填写的交易号 <code>{proof.transaction_id}</code></p> : null}
    {ocr ? <p>图片转录供参考：{[ocr.reference, ocr.amount, ocr.currency, ocr.date, ocr.time, ocr.memo].filter(Boolean).join(' · ') || '没有可识别字段'}</p> : null}
    {(refund || proof) && order.payment_state !== 'charged_back' && order.refunded_minor < order.amount_minor ? (
      <form method="post" action={endpoint} onSubmit={handleSubmit} aria-labelledby={id} className={styles.form}>
        <h3 id={id}>{refund ? '记录已完成退款' : '根据商户实际流水确认到账'}</h3>
        <div className={styles.adminFields}>
          <label className={styles.field}>商户流水编号<Input className="ui-input" name="statementReference" required maxLength={120} /></label>
          {refund ? <label className={styles.field}>累计已退金额（元）<Input className="ui-input" name="refund" inputMode="decimal" required /></label> : <>
            <label className={styles.field}>流水渠道<Select className="ui-input" name="channel" defaultValue="" required>
              <option value="" disabled>选择流水渠道</option>{Object.entries(qrChannelNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select></label>
            <label className={styles.field}>流水币种<Select className="ui-input" name="currency" defaultValue="" required>
              <option value="" disabled>选择流水币种</option><option value="cny">人民币</option>
            </Select></label>
            {fields.map(([name, label, type]) => <label className={styles.field} key={name}>{label}
              <Input className="ui-input" name={name} type={type} required step={type === 'datetime-local' ? 1 : undefined}
                inputMode={name === 'amount' || name === 'fee' ? 'decimal' : undefined} />
            </label>)}
          </>}
        </div>
        <label className={styles.choice}><input type="checkbox" name="confirmed" required />我已登录收款商户并核对实际流水。</label>
        <div><Button type="submit" variant="primary" disabled={busy}>{refund ? '记录退款' : '确认到账'}</Button></div>
      </form>
    ) : null}
    <p role="status">{message}</p>
    {error ? <p role="alert" className={styles.error}>{error}</p> : null}
  </div>
}

export function MembershipPaymentsAdmin({ enabled }: { enabled: boolean }) {
  const [state, setState] = useState<keyof typeof states>('processing')
  const [page, setPage] = useState(1)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const [selectedOrder, setSelectedOrder] = useState<string | null>(null)
  const { data, error, mutate } = useSWR<Queue>(enabled ? endpoint + '?state=' + state + '&page=' + page : null,
    (url: string) => fetch(url).then(readMembershipResponse<Queue>))

  async function save(body: object | FormData, label: string) {
    if (busy) return
    setBusy(true)
    setMessage('')
    setFailure('')
    try {
      await post(body)
      await mutate()
      setMessage(label)
    } catch (caught) { setFailure(caught instanceof Error ? caught.message : '保存失败。') }
    finally { setBusy(false) }
  }

  return <main className="admin-section" data-main-content tabIndex={-1}>
    <AdminPageHeader title="会员订单与扫码核验"
      actions={<Link className="ds-button ds-button--secondary" href="/admin/memberships">返回会员管理</Link>} />
    {!enabled ? <p>当前环境未开放测试付款。</p> : <>
      <section className="ds-panel ds-inset ds-stack" aria-labelledby="payment-queue">
        <div className={styles.row}><h2 id="payment-queue">订单</h2>
          <label className={styles.actions}>状态 <Select className="ui-input" value={state} onChange={event => {
            setState(event.target.value as keyof typeof states); setPage(1); setSelectedOrder(null)
          }}>{Object.entries(states).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></label>
        </div>
        {error ? <p role="alert">订单读取失败。 <Button type="button" variant="secondary" onClick={() => void mutate()}>重试</Button></p>
          : !data ? <p>正在读取订单…</p> : !data.orders.length ? <p>没有符合条件的订单。</p> : null}
        <ul className={styles.list}>
          {data?.orders.map(order => <li className={styles.line} key={order.id}>
            <div className={styles.row}><strong>{membershipNames[order.tier]} · {order.method === 'qr' ? '扫码' : 'Stripe'} · {cnyAmount(order.amount_minor)}</strong>
              <span>{states[order.payment_state as keyof typeof states] || (order.payment_state === 'pending' ? '待付款' : '付款失败')}</span></div>
            <p className={styles.muted}><code>{order.id}</code> · {membershipDate(order.created_at)}</p>
            {order.membership_qr_accounts ? <p>期望收款账户 {order.membership_qr_accounts.account_reference} · 备注 <code>{order.memo}</code> · 截止 {membershipDate(order.expires_at)}</p> : null}
            {order.paid_at ? <p>到账 {membershipDate(order.paid_at)} · 交易号 <code>{order.transaction_id}</code> · 退款 {cnyAmount(order.refunded_minor)}</p> : null}
            {order.starts_at ? <p>权益 {membershipDate(order.starts_at)} 至 {membershipDate(order.ends_at)}{order.qr_bonus_applied ? ' · 已计入扫码额度' : ''}</p> : null}
            {order.paid_minor !== null ? <p className={styles.muted}>
              结算币种 {order.settlement_currency?.toUpperCase() || '待核对'} · 净额 {order.settlement_minor ?? '—'} · 手续费 {order.settlement_fee_minor ?? '—'} · 换汇费 {order.conversion_fee_minor ?? '—'}（币种最小单位） · 汇率 {order.exchange_rate ?? '—'}
            </p> : null}
            <small className={styles.muted}>权益版本 <code>{order.policy_id}</code></small>
            {order.method === 'qr' ? <div><Button type="button" variant="secondary" aria-expanded={selectedOrder === order.id}
              onClick={() => setSelectedOrder(selectedOrder === order.id ? null : order.id)}>{selectedOrder === order.id ? '收起核验' : '核验到账或退款'}</Button></div> : null}
            {selectedOrder === order.id ? <StatementForm order={order} onSaved={() => { void mutate() }} /> : null}
          </li>)}
        </ul>
        {page > 1 || data?.hasMore ? <nav aria-label="审核订单分页" className={styles.actions}>
          <Button variant="secondary" type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</Button>
          <span>第 {page} 页</span>
          <Button variant="secondary" type="button" disabled={!data?.hasMore} onClick={() => setPage(page + 1)}>下一页</Button>
        </nav> : null}
      </section>
      <section className="ds-panel ds-inset ds-stack" aria-labelledby="payment-accounts">
        <h2 id="payment-accounts">测试商户二维码</h2>
        {data?.accounts.map(account => <div className={styles.row} key={account.id}>
          <p>{qrChannelNames[account.channel]} · {account.payee} · {account.account_reference}</p>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void save({ action: 'disable', channel: account.channel }, '收款方式已关闭。')}>停止新订单</Button>
        </div>)}
        <form className={styles.form} method="post" action={endpoint} encType="multipart/form-data" aria-labelledby="payment-accounts"
          onSubmit={event => { event.preventDefault(); void save(new FormData(event.currentTarget), '已保存测试收款码。') }}>
          <div className={styles.adminFields}>
            <label className={styles.field}>收款渠道<Select className="ui-input" name="channel" required>{Object.entries(qrChannelNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></label>
            <label className={styles.field}>商户显示名称<Input className="ui-input" name="payee" required maxLength={120} /></label>
            <label className={styles.field}>商户流水的收款账户标识<Input className="ui-input" name="account" required maxLength={120} /></label>
            <label className={styles.field}>二维码图片（最多 300 KB）<input type="file" name="image" accept="image/jpeg,image/png,image/webp" required /></label>
          </div>
          <label className={styles.choice}><input type="checkbox" name="confirmed" required />我已核对这是合规的测试商户收款码。</label>
          <div><Button type="submit" variant="primary" disabled={busy}>保存收款码</Button></div>
        </form>
      </section>
      <section className="ds-panel ds-inset ds-stack" aria-labelledby="marketing-settings">
        <h2 id="marketing-settings">邀请码预算</h2>
        <p className={styles.muted}>在<Link href="/admin/models/quota">成本与会员额度</Link>发布价格版本并创建营销预算。</p>
        {data ? <form className={styles.form} method="post" action={endpoint} aria-labelledby="marketing-settings"
          key={(data.settings?.marketing_wallet_id || '') + ':' + (data.settings?.referral_cap ?? 3)}
          onSubmit={event => {
            event.preventDefault()
            const fields = new FormData(event.currentTarget)
            void save({ action: 'settings', wallet: fields.get('wallet') || null, cap: Number(fields.get('cap')) }, '已保存邀请码预算设置。')
          }}>
          <label className={styles.field}>营销预算<Select className="ui-input" name="wallet" defaultValue={data.settings?.marketing_wallet_id || ''}>
            <option value="">暂缓发放</option>{data.wallets.map(wallet => <option key={wallet.id} value={wallet.id}>{wallet.budget_cny} 元 · 已承诺 {wallet.committed_cny} 元 · {wallet.id.slice(0, 8)}</option>)}
          </Select></label>
          <label className={styles.field}>每个会员周期最大奖励份数<Input className="ui-input" name="cap" type="number" min="0" max="100" required defaultValue={data.settings?.referral_cap ?? 3} /></label>
          <div><Button type="submit" variant="primary" disabled={busy}>保存预算设置</Button></div>
        </form> : null}
      </section>
      <p role="status">{message}</p>
      {failure ? <p role="alert" className={styles.error}>{failure}</p> : null}
    </>}
  </main>
}
