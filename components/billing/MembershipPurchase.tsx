'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { Check } from 'lucide-react'
import { Button, Checkbox, Input, Radio } from '@/components/ui/controls'
import { cnyAmount, membershipDate, membershipNames, qrChannelNames, type MembershipOffer, type MembershipTier, type QrChannel, type QrOrder } from '@/lib/billing/membership-offers'
import { readMembershipResponse } from './membership-requests'
import { stripePaymentUrl } from '@/lib/billing/client-navigation'
import styles from './membership-v2.module.css'

type CheckoutResult = { url?: string; qr?: QrOrder }

export async function requestMembershipCheckout(payload: object) {
  return readMembershipResponse<CheckoutResult>(await fetch('/api/billing/checkout', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
  }))
}

export function QrPaymentForm({ order, onSaved }: { order: QrOrder; onSaved: () => void }) {
  const id = useId()
  const busy = useRef(false)
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy.current) return
    const form = event.currentTarget
    const body = new FormData(form)
    busy.current = true
    setSubmitting(true)
    setError('')
    setMessage('')
    try {
      await readMembershipResponse(await fetch('/api/billing/payment-proof', { method: 'POST', body }))
      form.reset()
      setMessage('已提交凭证。确认商户流水后，订单状态会在会员中心更新。')
      onSaved()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '凭证提交失败，请重试。')
    } finally {
      busy.current = false
      setSubmitting(false)
    }
  }

  return <section className={styles.stack} aria-labelledby={`${id}-title`}>
    <h2 id={`${id}-title`}>{qrChannelNames[order.channel]}扫码测试</h2>
    <p>收款方为 {order.payee}，测试金额 {cnyAmount(order.amount)}。请使用测试商户环境。</p>
    <Image className={styles.qr} src={order.image} alt={`${order.payee}的${qrChannelNames[order.channel]}测试收款码`} unoptimized width={200} height={200} />
    <dl className={styles.facts}>
      <div><dt>付款备注</dt><dd><code>{order.memo}</code></dd></div>
      <div><dt>订单截止（北京时间）</dt><dd>{membershipDate(order.expiresAt)}</dd></div>
    </dl>
    <form className={styles.form} action="/api/billing/payment-proof" method="post" encType="multipart/form-data"
      onSubmit={upload} aria-labelledby={`${id}-proof`}>
      <h3 id={`${id}-proof`}>提交付款凭证</h3>
      <input type="hidden" name="order" value={order.id} />
      <label className={styles.field}>交易编号（必填）
        <Input name="transactionId" pattern="[A-Za-z0-9_\-]{6,120}" maxLength={120} required />
      </label>
      <label className={styles.field}>付款截图（必填，最多 2.8 MB）
        <input type="file" name="image" accept="image/png,image/jpeg,image/webp" required />
      </label>
      <label className={styles.choice}><input type="checkbox" name="allowOcr" />同意用 AI 识别图片中的金额、时间和备注（选填）</label>
      <p className={styles.muted}>请遮盖无关财务信息。图片最多保留 30 天。</p>
      <div><Button variant="primary" type="submit" disabled={submitting}>提交凭证</Button></div>
    </form>
    <p role="status">{message}</p>
    {error ? <p className={styles.error} role="alert">{error}</p> : null}
  </section>
}

export function MembershipPurchase({ offers, channels, stripeReady, signedIn, blocked, initialTier }: {
  offers: MembershipOffer[]; channels: QrChannel[]; stripeReady: boolean; signedIn: boolean; blocked: boolean; initialTier?: MembershipTier
}) {
  const id = useId()
  const pending = useRef(false)
  const requestId = useRef('')
  const [tier, setTier] = useState<MembershipTier>(initialTier || offers[0]?.tier || 'pro')
  const [method, setMethod] = useState<'stripe' | QrChannel>(stripeReady ? 'stripe' : channels[0] || 'stripe')
  const [busy, setBusy] = useState(false)
  const [qr, setQr] = useState<QrOrder | null>(null)
  const [error, setError] = useState('')
  const enabled = signedIn && !blocked && offers.length > 0 && Boolean(stripeReady || channels.length)
  const selected = offers.find(offer => offer.tier === tier)

  async function purchase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current || !selected || !enabled) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      requestId.current ||= crypto.randomUUID()
      const result = await requestMembershipCheckout({
        action: 'order', tier, requestId: requestId.current, policyId: selected.policy_id, termsConsent: true,
        method: method === 'stripe' ? 'stripe' : 'qr', ...(method === 'stripe' ? {} : { channel: method })
      })
      if (result.url) {
        window.location.assign(stripePaymentUrl(result.url, 'checkout.stripe.com'))
        return
      }
      setQr(result.qr || null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '订单创建失败，请重试。')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  if (qr) return <QrPaymentForm order={qr} onSaved={() => undefined} />
  return <div id="membership-checkout" className={styles.stack}>
    <form action="/api/billing/checkout" method="post" onSubmit={purchase} className={styles.form} aria-labelledby={`${id}-title`}>
      <h2 className="sr-only" id={`${id}-title`}>会员方案</h2>
      <fieldset disabled={busy}>
        <legend>选择档位</legend>
        <div className={styles.options}>
          {Object.entries(membershipNames).map(([key, name]) => {
            const offer = offers.find(row => row.tier === key)
            return <label className={styles.option} key={key}>
              <Radio name="tier" value={key} checked={key === tier && Boolean(offer)} disabled={!offer}
                onChange={() => { setTier(key as MembershipTier); requestId.current = '' }} />
              <span className={styles.planName}>{name}</span>
              <Check className={styles.planCheck} size={18} aria-hidden="true" />
              <span className={styles.planPrice}>{offer ? cnyAmount(offer.amount_minor) : '价格待发布'}</span>
              <span className={styles.planTerm}>30 天</span>
            </label>
          })}
        </div>
      </fieldset>
      <p className={styles.muted}>三档使用相同的 AI 功能、模型和输出上限，额度随档位变化。每次购买 30 天，到期手动续购。</p>
      {enabled ? <>
        <fieldset disabled={busy}>
          <legend>测试付款方式</legend>
          <div className={styles.actions}>
            {stripeReady ? <label className={styles.choice}><Radio name="method" value="stripe" checked={method === 'stripe'}
              onChange={() => { setMethod('stripe'); requestId.current = '' }} />Stripe 收银台</label> : null}
            {channels.map(channel => <label className={styles.choice} key={channel}>
              <Radio name="method" value={channel} checked={method === channel}
                onChange={() => { setMethod(channel); requestId.current = '' }} />{qrChannelNames[channel]}扫码
            </label>)}
          </div>
        </fieldset>
        {method !== 'stripe' && selected ? <p className={styles.muted}>扫码额外额度 {selected.qr_bonus_percent}%，以核验后的订单预算为准。</p> : null}
        <Checkbox className={styles.choice} name="termsConsent" required>我同意<Link href="/terms" target="_blank">服务条款</Link>及<Link href="/privacy" target="_blank">隐私政策</Link>。</Checkbox>
        <div><Button type="submit" disabled={!selected} busy={busy}>{busy ? '正在创建订单…' : method === 'stripe' ? '前往测试收银台' : '创建扫码订单'}</Button></div>
      </> : null}
    </form>
    {!signedIn ? <div><Link className="ds-button ds-button--primary" href="/login?next=%2Fpricing">登录账号</Link></div>
      : blocked ? <p className={styles.muted}>如需处理账号状态，请<Link href="/support">联系支持</Link>。</p>
        : offers.length === 0 ? <p className={styles.muted}>当前会员价格方案暂未开放发布，请稍后关注或前往帮助中心了解详情。</p>
          : !enabled ? <p className={styles.muted}>在线支付通道当前未开启。</p> : null}
    {error ? <p className={styles.error} role="alert">{error}</p> : null}
  </div>
}
