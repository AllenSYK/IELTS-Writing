'use client'

import Link from 'next/link'
import { useId, useState } from 'react'
import useSWR from 'swr'
import { WorkspaceFrame } from '@/components/ui/WorkspaceControls'
import { Badge, Button, ListRow, Progress } from '@/components/ui/controls'
import { LogoutButton } from '@/app/dashboard/LogoutButton'
import { quotaWindows, type MemberQuota } from '@/lib/ai-quota-public'
import type { MembershipSummary } from '@/lib/billing/membership'
import { cnyAmount, membershipDate, membershipNames, type MembershipOrderSummary, type MembershipTier, type QrOrder } from '@/lib/billing/membership-offers'
import { BillingRecords, type BillingSubscription } from './BillingRecords'
import { QrPaymentForm, requestMembershipCheckout } from './MembershipPurchase'
import { readMembershipResponse } from './membership-requests'
import { stripePaymentUrl } from '@/lib/billing/client-navigation'
import styles from './membership-v2.module.css'

type OrdersResponse = { membership: MembershipSummary; orders: MembershipOrderSummary[]; hasMore: boolean; observedAt: string }
type LegacyStatus = { subscription: BillingSubscription | null; canManage: boolean }

const orderStates = {
  pending: '待付款', processing: '待核验', failed: '付款失败', paid: '已付款',
  refunded: '已退款', disputed: '争议处理中', charged_back: '已拒付'
} satisfies Record<MembershipOrderSummary['payment_state'], string>

export function MemberQuotaPanel({ userId, active }: { userId: string; active: boolean }) {
  const title = useId()
  const { data, error, mutate } = useSWR<MemberQuota>(active ? ['membership-usage', userId] : null,
    () => fetch('/api/user/ai-quota').then(readMembershipResponse<MemberQuota>))
  return (
    <section className={styles.settingsCard} aria-labelledby={title}>
      <div className={styles.row}>
        <h2 id={title} className={styles.sectionTitle}>AI 使用额度</h2>
        {data?.state === 'metered' ? <span className={styles.muted}>按真实滚动时长恢复</span> : null}
      </div>
      {!active ? <p className={styles.muted}>开通有效会员后，这里会实时展示 5 小时 / 24 小时 / 7 天滚动额度与恢复时间。</p>
        : error ? <p role="alert">额度读取失败。 <Button variant="secondary" type="button" onClick={() => void mutate()}>重试</Button></p>
          : !data ? <p className={styles.muted}>正在读取额度…</p>
            : data.state === 'metered' ? (
              <div className={styles.quota}>
                {quotaWindows.map(([key, label]) => {
                  const window = data.windows[key]
                  return (
                    <label key={key} className={styles.quotaRow}>
                      <div className={styles.row}>
                        <span>{label}</span>
                        <span className={styles.numbers}>已用 {window.usedPercent}%</span>
                      </div>
                      <Progress label={label} max={100} value={Math.max(0, Math.min(100, window.usedPercent))} />
                      {window.recoversAt ? <small className={styles.muted}>恢复时间（北京时间）{membershipDate(window.recoversAt)}</small> : null}
                    </label>
                  )
                })}
              </div>
            ) : data.state === 'legacy_unlimited' ? (
              <p>旧会员过渡期 AI 额度不限，到期时间（北京时间）{membershipDate(data.periodEndsAt)}。</p>
            ) : <p className={styles.muted}>当前权益暂无可展示的额度计量。</p>}
    </section>
  )
}

export function MembershipCenter({ userId, initialMembership, accountLabel, checkout, returnOrder, paymentAvailable, destination, wordReviewPayment }: {
  userId: string; initialMembership: MembershipSummary; accountLabel: string; checkout?: string; returnOrder?: string;
  paymentAvailable: boolean; destination?: { href: string; label: string } | null;
  wordReviewPayment: { href: string; testMode: boolean } | null
}) {
  const [page, setPage] = useState(1)
  const [qr, setQr] = useState<QrOrder | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const { data, error: ordersError, mutate } = useSWR<OrdersResponse>(['membership-orders', userId, page],
    () => fetch(`/api/billing/membership-orders?page=${page}`).then(readMembershipResponse<OrdersResponse>), {
      refreshInterval: result => checkout === 'success' && page === 1 &&
        (!result || result.orders.some(row => row.id === returnOrder && ['pending', 'processing'].includes(row.payment_state))) ? 3500 : 0
    })
  const { data: legacy } = useSWR<LegacyStatus>(['legacy-billing', userId], () => fetch('/api/billing/status').then(readMembershipResponse<LegacyStatus>))
  const membership = data?.membership || initialMembership
  const latestExpiry = membership.expiresAt || data?.orders
    .filter(row => row.payment_state === 'paid' && row.ends_at && Date.parse(row.ends_at) <= Date.parse(data.observedAt))
    .sort((a, b) => Date.parse(b.ends_at!) - Date.parse(a.ends_at!))[0]?.ends_at || null
  const tier = membership.plan && membershipNames[membership.plan as MembershipTier]
  const returned = data?.orders.find(row => row.id === returnOrder)
  const checkoutMessage = checkout === 'success' && returned
    ? returned.payment_state === 'paid' ? '该订单已确认到账。' : `该订单当前状态为${orderStates[returned.payment_state]}。`
    : checkout === 'success' && !data ? '正在读取订单状态。' : checkout === 'canceled' && returned ? '已返回会员中心，可在订单记录继续付款。' : ''

  async function run(action: 'portal' | 'resume', orderId?: string) {
    if (busy) return
    setError('')
    setBusy(orderId || action)
    try {
      if (action === 'portal') {
        const result = await readMembershipResponse<{ url: string }>(await fetch('/api/billing/portal', { method: 'POST' }))
        window.location.assign(stripePaymentUrl(result.url, 'billing.stripe.com'))
      } else {
        const result = await requestMembershipCheckout({ action, orderId })
        if (result.url) window.location.assign(stripePaymentUrl(result.url, 'checkout.stripe.com'))
        if (result.qr) setQr(result.qr)
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '暂时无法打开，请稍后重试。')
    } finally {
      setBusy('')
    }
  }

  return (
    <WorkspaceFrame width="reading" aria-label="会员中心">
      <div className={styles.pageStack}>
        <div className={styles.accountHeader}>
          <p className={styles.accountMeta}>当前账号：{accountLabel}</p>
          <div className={styles.actions}>
            <Link className="ds-button ds-button--secondary" href="/settings">账号与隐私</Link>
            <Link className="ds-button ds-button--quiet" href="/forgot-password?change=1">重设密码</Link>
            <LogoutButton />
          </div>
        </div>

        <section className={styles.settingsCard} aria-labelledby="membership-detail">
          <div className={styles.row}>
            <h2 id="membership-detail" className={styles.sectionTitle}>当前会员与权益</h2>
            {!membership.suspended ? (
              <Link className="ds-button ds-button--primary" href={tier ? `/pricing?tier=${membership.plan}` : '/pricing'}>
                {membership.active ? '续购或升级' : '查看会员方案'}
              </Link>
            ) : (
              <Link className="ds-button ds-button--secondary" href="/support">核实账号状态</Link>
            )}
          </div>
          <dl className={styles.facts}>
            <div><dt>会员档位</dt><dd>{membership.active ? tier || '历史会员权益' : '当前无有效会员'}</dd></div>
            <div><dt>权益到期（北京时间）</dt><dd>{membershipDate(latestExpiry)}</dd></div>
            {membership.active ? <div><dt>剩余时长</dt><dd>{membership.remainingDays} 天</dd></div> : null}
          </dl>
          <div className={styles.quickLinks}>
            <Link href="/billing/invitations">邀请好友获取额外额度</Link>
            <Link href="/history">查看写作历史</Link>
            {membership.active && destination ? <Link href={destination.href}>前往{destination.label}</Link> : null}
          </div>
        </section>

        <MemberQuotaPanel userId={userId} active={membership.active} />

        {wordReviewPayment ? (
          <div className={styles.actions}>
            <a className="ds-button ds-button--secondary" href={wordReviewPayment.href} referrerPolicy="no-referrer">
              雅思单词批改（单次） · £0.30{wordReviewPayment.testMode ? '（测试）' : ''}
            </a>
          </div>
        ) : null}

        <section className={styles.settingsCard} id="orders" aria-labelledby="membership-orders">
          <div className={styles.row}>
            <h2 id="membership-orders" className={styles.sectionTitle}>订单记录</h2>
            <Button variant="secondary" type="button" onClick={() => void mutate()}>刷新订单</Button>
          </div>
          {checkoutMessage ? <p role="status" className={styles.statusCopy}>{checkoutMessage}</p> : null}
          {ordersError ? <p role="alert" className={styles.error}>订单暂时无法读取。</p>
            : !data ? <p className={styles.muted}>正在读取订单…</p>
              : !data.orders.length ? <p className={styles.muted}>暂无单次会员订单记录。</p> : null}
          {error ? <p className={styles.error} role="alert">{error}</p> : null}
          {qr ? (
            <div className={styles.stack}>
              <QrPaymentForm order={qr} onSaved={() => { void mutate() }} />
              <div><Button variant="secondary" type="button" onClick={() => setQr(null)}>收起扫码详情</Button></div>
            </div>
          ) : null}
          {data?.orders.length ? (
            <ul className={styles.list}>
              {data.orders.map(order => {
                const expired = Date.parse(order.expires_at) <= Date.parse(data.observedAt)
                const resumable = !expired && (order.payment_state === 'pending' || (order.method === 'qr' && order.payment_state === 'processing'))
                const label = order.payment_state === 'pending' && expired ? '订单已过期' : orderStates[order.payment_state]
                return (
                  <ListRow key={order.id} className={styles.line}>
                    <div className={styles.row}>
                      <strong>{membershipNames[order.tier]} · {order.method === 'qr' ? '扫码' : 'Stripe'}</strong>
                      <span className={styles.numbers}>{cnyAmount(order.amount_minor)} <Badge>{label}</Badge></span>
                    </div>
                    <small className={styles.muted}>{membershipDate(order.created_at)} · <code className={styles.numbers}>{order.id}</code></small>
                    {order.starts_at && order.ends_at ? <small className={styles.muted}>权益周期 {membershipDate(order.starts_at)} 至 {membershipDate(order.ends_at)}{order.qr_bonus_applied ? ' · 扫码额度已计入' : ''}</small> : null}
                    {order.refunded_minor > 0 ? <small>退款 {cnyAmount(order.refunded_minor)}</small> : null}
                    {resumable && paymentAvailable ? <div><Button variant="secondary" type="button" disabled={Boolean(busy)} onClick={() => void run('resume', order.id)}>{order.payment_state === 'processing' ? '查看扫码订单' : '继续付款'}</Button></div> : null}
                  </ListRow>
                )
              })}
            </ul>
          ) : null}
          {page > 1 || data?.hasMore ? (
            <nav className={styles.actions} aria-label="订单分页">
              <Button variant="secondary" type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</Button>
              <span className={styles.muted}>第 {page} 页</span>
              <Button variant="secondary" type="button" disabled={!data?.hasMore} onClick={() => setPage(page + 1)}>下一页</Button>
            </nav>
          ) : null}
        </section>

        <BillingRecords
          userId={userId}
          membership={membership}
          subscription={legacy?.subscription}
          canManage={Boolean(legacy?.canManage)}
          busy={busy === 'portal'}
          onManage={() => void run('portal')}
        />

        <footer className={styles.footerLinks}>
          <Link href="/support">帮助与反馈</Link>
          <Link href="/terms">服务条款</Link>
          <Link href="/privacy">隐私政策</Link>
        </footer>
      </div>
    </WorkspaceFrame>
  )
}
