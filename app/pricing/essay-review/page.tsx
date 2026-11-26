import { randomUUID } from 'node:crypto'
import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowLeft, CreditCard, Mail } from 'lucide-react'
import { AuthBrandHeader } from '@/components/auth/AuthBrandHeader'
import { essayReviewOffer, essayReviewPrice } from '@/lib/billing/essay-review-offer'
import { essayReviewCheckoutEnabled, readEssayReviewPayment } from '@/lib/billing/essay-review'
import './essay-review.css'

export const metadata: Metadata = {
  title: essayReviewOffer.name,
  robots: { index: false, follow: true }
}

const supportEmail = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'qgyxzq@gmail.com'
const checkoutMessages: Record<string, string> = {
  canceled: '已返回服务页面。如需购买，可以继续付款。',
  error: '暂时无法打开收银台，请重试。',
  'rate-limited': '请求过于频繁，请稍后重试。'
}

export default async function EssayReviewPage({ searchParams }: {
  searchParams: Promise<{ checkout?: string; session_id?: string }>
}) {
  const { checkout, session_id: sessionId } = await searchParams
  const statusPage = typeof sessionId === 'string'
  const payment = statusPage ? await readEssayReviewPayment(sessionId).catch(() => null) : null
  const message = typeof checkout === 'string' && Object.hasOwn(checkoutMessages, checkout) ? checkoutMessages[checkout] : null
  const mailto = payment?.status === 'paid'
    ? `mailto:${supportEmail}?subject=${encodeURIComponent(essayReviewOffer.name)}&body=${encodeURIComponent(`付款编号 ${payment.reference}\n\n作文题目\n\n作文正文\n`)}`
    : null

  return (
    <main className="essay-review-page" data-main-content tabIndex={-1}>
      <header className="essay-review-header">
        <AuthBrandHeader />
        <Link href="/pricing"><ArrowLeft size={16} aria-hidden="true" />返回会员方案</Link>
      </header>
      <section className="essay-review-card" aria-labelledby="essay-review-title">
        <h1 id="essay-review-title">{essayReviewOffer.name}</h1>
        {payment?.status === 'paid' ? (
          <>
            <h2>已收到 {essayReviewPrice}</h2>
            <p>请将雅思作文题目、正文和付款编号发送到 {supportEmail}。</p>
            <p className="essay-review-reference">付款编号 <code>{payment.reference}</code></p>
            <a className="ui-primary-button" href={mailto || undefined}><Mail size={18} aria-hidden="true" />发送作文</a>
          </>
        ) : statusPage ? (
          <>
            <h2>{payment?.status === 'pending' ? '付款确认中' : '暂未确认到账'}</h2>
            <p>{payment?.status === 'unpaid' ? '如收银台显示付款失败，可返回服务页面重新付款。' : '请稍后刷新页面核对。若已付款，保留付款凭据并联系支持核实。'}</p>
            {payment?.status === 'unpaid' ? <Link href={essayReviewOffer.path}>返回服务页面</Link> :
              <><a href={`${essayReviewOffer.path}?session_id=${encodeURIComponent(sessionId)}`}>刷新付款状态</a><a href={`mailto:${supportEmail}`}>联系支持</a></>}
          </>
        ) : (
          <>
            <p className="essay-review-price"><strong>{essayReviewPrice}</strong><span> / 篇</span></p>
            <p>单次支付，适用于一篇雅思作文。付款确认后，按页面指引通过邮件提交作文。</p>
            {message ? <p role="status">{message}</p> : null}
            {essayReviewCheckoutEnabled() ? (
              <form action="/api/billing/essay-review" method="post" aria-labelledby="essay-review-title">
                <input type="hidden" name="attempt" value={randomUUID()} />
                <button type="submit" className="ui-primary-button"><CreditCard size={18} aria-hidden="true" />支付 {essayReviewPrice}</button>
              </form>
            ) : <p role="status">付款暂未开放，请稍后再试。</p>}
            <p className="essay-review-terms">由 Stripe 处理付款。<Link href="/terms">服务条款</Link></p>
          </>
        )}
      </section>
    </main>
  )
}
