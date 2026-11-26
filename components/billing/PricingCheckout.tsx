'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import useSWR from 'swr'
import { ArrowRight, CreditCard, Loader2, RefreshCw, ShieldCheck } from 'lucide-react'
import type { BillingStatus } from './BillingClient'
import { TrialChoices } from './TrialChoices'
import { CenteredDialog } from '@/components/ui/CenteredDialog'
import type { TrialOffer } from '@/lib/billing/config'
import { stripePaymentUrl } from '@/lib/billing/client-navigation'
import './pricing-checkout.css'

async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, { method: body === undefined ? 'GET' : 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.message || '暂时无法处理，请稍后重试。')
  return result as T
}

export function PricingCheckout({ userId, prepaidReady, paypalReady, checkoutResult, destination, children }: {
  userId: string
  prepaidReady: boolean
  paypalReady: boolean
  checkoutResult?: string
  destination?: { href: string; label: string } | null
  children: ReactNode
}) {
  const { data, error: loadError, mutate } = useSWR<BillingStatus>(['billing-status', userId], () => request<BillingStatus>('/api/billing/status'))
  const [selected, setSelected] = useState(prepaidReady ? 'prepaid-cny' : 'month')
  const [consents, setConsents] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(checkoutResult === 'success' ? '正在核对付款结果，请稍候。' : checkoutResult === 'canceled' ? '已返回开通页面，可以重新选择付款方式。' : '')
  const [trialOpen, setTrialOpen] = useState(false)
  const [trialConsent, setTrialConsent] = useState(false)
  const running = useRef(false)
  const target = destination?.href || '/practice'
  const prepaid = selected.startsWith('prepaid-')
  const currency = selected === 'prepaid-gbp' ? 'gbp' : 'cny'
  const monthly = data?.plans.find((plan) => plan.interval === 'month')
  const offer = currency === 'gbp' ? data?.paypalPrepaid : data?.prepaid
  const amount = prepaid ? offer?.amount ?? (currency === 'gbp' ? 249 : 1999) : monthly?.amount ?? 1999
  const existing = Boolean(data?.subscription && !['canceled', 'incomplete_expired'].includes(data.subscription.status))
  const held = Boolean(data?.membership.suspended || data?.subscription?.risk_hold)
  const available = Boolean(data && (prepaid ? offer : data.available && monthly))
  const amountText = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount / 100)

  useEffect(() => {
    if (data?.membership.active) window.location.replace(target)
  }, [data?.membership.active, target])

  const refresh = useCallback(async () => {
    await request('/api/billing/reconcile', {})
    const latest = await mutate()
    if (latest?.membership.active) window.location.replace(target)
    return latest
  }, [mutate, target])

  useEffect(() => {
    if (checkoutResult !== 'success') return
    let canceled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let attempts = 0
    async function check() {
      attempts += 1
      try {
        const latest = await refresh()
        if (canceled || latest?.membership.active) return
        setNotice('付款结果仍在确认中。确认到账后会自动进入学习页面，也可以手动刷新状态。')
        if (attempts < 4) timer = setTimeout(() => void check(), 8000)
      } catch (caught) {
        if (!canceled) setError(caught instanceof Error ? caught.message : '暂时无法核对付款，请手动刷新状态。')
      }
    }
    void check()
    return () => { canceled = true; if (timer) clearTimeout(timer) }
  }, [checkoutResult, refresh])

  async function run(action: string, endpoint?: string, body?: unknown) {
    if (running.current) return
    running.current = true; setBusy(action); setError('')
    try {
      if (action === 'refresh') {
        const latest = await refresh()
        if (!latest?.membership.active) setNotice('当前还没有确认生效的会员权益。如已付款，请稍后刷新或联系支持。')
      } else {
        const result = await request<{ url: string }>(endpoint!, body)
        window.location.assign(stripePaymentUrl(result.url))
      }
    } catch (caught) { setError(caught instanceof Error ? caught.message : '操作失败，请稍后重试。') }
    finally { running.current = false; setBusy(null) }
  }

  async function startTrial(offer: TrialOffer) {
    if (running.current || (offer === 'card' && !trialConsent)) return
    running.current = true; setBusy(`trial-${offer}`); setError('')
    try {
      const result = await request<{ active?: boolean; url?: string }>('/api/billing/trial', offer === 'card' ? { offer, autoRenewConsent: true } : { offer })
      if (result.url) window.location.assign(stripePaymentUrl(result.url))
      else if (result.active) {
        const latest = await mutate()
        if (latest?.membership.active) window.location.replace(target)
        else setNotice('正在确认试用权益，请刷新会员状态。')
      } else throw new Error('试用状态尚未确认，请稍后刷新。')
    } catch (caught) { setError(caught instanceof Error ? caught.message : '试用开通失败，请重试。') }
    finally { running.current = false; setBusy(null) }
  }

  return (
    <div className="pricing-checkout" id="membership-checkout">
      <fieldset className="pricing-checkout-options" disabled={Boolean(busy)}>
        <legend>选择开通方式</legend>
        {prepaidReady ? <label><input type="radio" name="membership-purchase" value="prepaid-cny" checked={selected === 'prepaid-cny'} onChange={() => setSelected('prepaid-cny')} /><span>单次开通30天</span></label> : null}
        <label><input type="radio" name="membership-purchase" value="month" checked={selected === 'month'} onChange={() => setSelected('month')} /><span>按月自动续费</span></label>
        {paypalReady ? <label><input type="radio" name="membership-purchase" value="prepaid-gbp" checked={selected === 'prepaid-gbp'} onChange={() => setSelected('prepaid-gbp')} /><span>PayPal 单次付款</span></label> : null}
      </fieldset>
      <div className="pricing-offer-top"><span id="monthly-plan">{prepaid ? '30天写作会员' : '月度写作会员'}</span><span className="pricing-plan-tag">{prepaid ? '不自动续费' : '自动续费'}</span></div>
      <p className="pricing-offer-price"><span>{currency === 'gbp' ? '£' : '¥'}</span><strong>{amountText}</strong><span>/ {prepaid ? '30天' : '月'}</span></p>
      <p className="pricing-offer-caption">{prepaid ? `${currency === 'gbp' ? 'PayPal' : '支付宝 / 微信 / 银行卡'}，到期后手动续购` : '人民币计价，每月自动续费，可取消下一期'}</p>
      {children}
      {notice ? <p className="pricing-checkout-notice" role="status">{notice}</p> : null}
      {error || loadError ? <p className="pricing-checkout-error" role="alert">{error || (loadError instanceof Error ? loadError.message : '会员状态暂时无法读取。')}</p> : null}
      {held ? <p className="pricing-checkout-notice">当前账号或付款需要核实，请<Link href="/support">联系支持</Link>。</p> : existing ? (
        <div className="pricing-checkout-existing"><p>你已有订阅，请先查看账单或处理已有订阅。</p>{data?.canManage ? <button type="button" className="pricing-checkout-button" disabled={Boolean(busy)} onClick={() => void run('portal', '/api/billing/portal', {})}>管理已有订阅<ArrowRight size={16} aria-hidden="true" /></button> : <Link href="/support">联系支持</Link>}</div>
      ) : (
        <>
          <label className="pricing-checkout-consent"><input type="checkbox" checked={Boolean(consents[selected])} onChange={(event) => setConsents((current) => ({ ...current, [selected]: event.target.checked }))} disabled={!available || Boolean(busy)} /><span>{prepaid ? '我同意' : '我同意每月自动续费，并已阅读'}<Link href="/terms" target="_blank" rel="noopener noreferrer">服务条款</Link>与<Link href="/privacy" target="_blank" rel="noopener noreferrer">隐私政策</Link>{prepaid ? '，本次付款不自动续费。' : '。可随时取消下一期续费。'}</span></label>
          <button type="button" className="pricing-checkout-button" disabled={!available || !consents[selected] || Boolean(busy)} onClick={() => void run('checkout', '/api/billing/checkout', prepaid ? { purchase: 'prepaid', currency, termsConsent: true } : { interval: 'month', autoRenewConsent: true })}>
            {busy === 'checkout' ? <Loader2 size={17} className="admin-spin" aria-hidden="true" /> : <CreditCard size={17} aria-hidden="true" />}{!data ? '正在读取会员方案…' : busy === 'checkout' ? '正在前往收银台…' : prepaid ? '单次开通30天' : '开通月度订阅'}<ArrowRight size={17} aria-hidden="true" />
          </button>
        </>
      )}
      <p className="pricing-secure"><ShieldCheck size={15} aria-hidden="true" />付款由 Stripe 安全处理，确认到账后即可开始练习</p>
      <div className="pricing-checkout-links"><button type="button" disabled={Boolean(busy)} onClick={() => void run('refresh')}><RefreshCw size={14} className={busy === 'refresh' ? 'admin-spin' : ''} aria-hidden="true" />刷新会员状态</button>{!held && !existing ? <button type="button" disabled={Boolean(busy) || Boolean(loadError)} onClick={() => setTrialOpen(true)}>先免费体验</button> : null}</div>
      <CenteredDialog open={trialOpen} title="先体验，再决定" description="每个账号可选择一种免费试用。免绑卡试用到期自动结束。" className="membership-access-dialog" onClose={() => { if (!busy) setTrialOpen(false) }}>
        <TrialChoices status={data?.trial} loading={!data} busy={busy} consent={trialConsent} onConsent={setTrialConsent} onStart={(offer) => void startTrial(offer)} />
        {error ? <p role="alert" className="pricing-checkout-error">{error}</p> : null}
      </CenteredDialog>
    </div>
  )
}
