import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowRight, BookOpen, FileCheck2, RotateCcw, Sparkles } from 'lucide-react'
import { AuthBrandHeader } from '@/components/auth/AuthBrandHeader'
import { BrandLogo } from '@/components/BrandLogo'
import { PricingMotion } from '@/components/billing/PricingMotion'
import { MembershipPurchase } from '@/components/billing/MembershipPurchase'
import { LogoutButton } from '@/app/dashboard/LogoutButton'
import { loadWebLicenseAccessSnapshot } from '@/lib/web-license/access'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/service'
import { membershipSummary } from '@/lib/billing/membership'
import { membershipDestination } from '@/lib/billing/navigation'
import { membershipStripeCheckoutEnabled } from '@/lib/billing/config'
import { loadMembershipCatalog, loadQrChannels } from '@/lib/billing/membership-orders'
import { membershipTiers, type MembershipTier } from '@/lib/billing/membership-offers'
import { getCurrentSupabaseUser } from '@/lib/web-license/auth'
import { BRAND_OG_IMAGE, BRAND_NAME, SITE_ORIGIN } from '@/lib/brand'
import './pricing.css'

const title = '雅思写作会员方案与支付'
const description = 'Pro、Max、Ultra 写作会员按人民币单次购买，30 天有效。三档均包含 AI 批改、写作练习与学习复盘。'
const canonical = SITE_ORIGIN + '/pricing'

export const metadata: Metadata = {
  title, description, alternates: { canonical },
  openGraph: { title, description, url: canonical, type: 'website', siteName: BRAND_NAME, images: [BRAND_OG_IMAGE] }
}

const benefits = [
  { icon: FileCheck2, title: '看懂每一次批改', text: '获取 IELTS 模拟估分，以及四项写作评分标准的反馈与改进建议。' },
  { icon: BookOpen, title: '把练习变成习惯', text: '使用写作题目、Task 1 / Task 2 练习与完整模考，安排自己的学习节奏。' },
  { icon: Sparkles, title: '让进步有迹可循', text: '回看历史作文，结合学习规划、错题本与能力分析，找到下一步练习方向。' }
]

export default async function PricingPage({ searchParams }: { searchParams: Promise<{ checkout?: string; next?: string; tier?: string }> }) {
  const [user, params] = await Promise.all([getCurrentSupabaseUser(), searchParams])
  const service = createSupabaseServiceRoleClient()
  const [snapshot, offers, channels] = await Promise.all([
    user ? loadWebLicenseAccessSnapshot(service, user.id) : null,
    loadMembershipCatalog(service).catch(() => []),
    user ? loadQrChannels(service) : []
  ])
  const isAdmin = snapshot?.profile?.role === 'admin'
  const membership = snapshot ? membershipSummary(snapshot) : null
  const gated = Boolean(user && !isAdmin && !membership?.active)
  const destination = membershipDestination(params.next)
  const initialTier = membershipTiers.find(tier => tier === params.tier) as MembershipTier | undefined

  return (
    <PricingMotion>
      <div className="pricing-ambient" aria-hidden="true"><span className="pricing-ambient-orb" /><span className="pricing-ambient-orb pricing-ambient-orb-secondary" /><span className="pricing-ambient-grid" /></div>
      <div className="pricing-container">
        <header className="pricing-header">
          {gated ? <BrandLogo size="md" showName priority className="pricing-account-brand" /> : <AuthBrandHeader />}
          <nav aria-label="会员页面导航" className={gated ? 'pricing-account-actions' : undefined}>{gated ? <><span>当前账号尚未开通会员</span><Link href="/billing">会员中心<ArrowRight size={15} aria-hidden="true" /></Link><LogoutButton /></> : <>{user ? <Link href={isAdmin ? '/admin' : '/billing'}>{isAdmin ? '返回管理后台' : '返回会员中心'}</Link> : <Link href="/login?next=%2Fpricing">登录账号</Link>}<a href="/billing#subscription-billing">我的订阅与账单<ArrowRight size={15} aria-hidden="true" /></a></>}</nav>
        </header>

        <section className="pricing-hero" aria-labelledby="pricing-title">
          <h1 id="pricing-title" data-pricing-reveal="">雅思写作会员</h1>
          <div className="pricing-journey" data-pricing-reveal="" role="img" aria-label="持续练习、获得反馈、复盘改进，形成学习循环">
            <svg className="pricing-journey-lines" viewBox="0 0 560 80" fill="none" aria-hidden="true">
              <path className="pricing-journey-track" d="M80 28H480M480 28C530 28 530 70 480 70H80C30 70 30 28 80 28" />
              <path className="pricing-journey-energy" d="M80 28H480M480 28C530 28 530 70 480 70H80C30 70 30 28 80 28" pathLength="100" />
            </svg>
            <span className="pricing-journey-step"><BookOpen size={15} aria-hidden="true" />持续练习</span>
            <span className="pricing-journey-step"><FileCheck2 size={15} aria-hidden="true" />获得反馈</span>
            <span className="pricing-journey-step"><RotateCcw size={15} aria-hidden="true" />复盘改进</span>
          </div>
        </section>

        <div className="pricing-layout">
          <section className="pricing-benefits" aria-labelledby="pricing-benefits-title">
            <h2 id="pricing-benefits-title" data-pricing-reveal="">会员权益</h2>
            {benefits.map(({ icon: Icon, title, text }) => (
              <article className="pricing-benefit" key={title} data-pricing-reveal="" data-pricing-spotlight="">
                <span><Icon size={23} aria-hidden="true" /></span>
                <div><h3>{title}</h3><p>{text}</p></div>
              </article>
            ))}
            <p className="pricing-estimate-note" data-pricing-reveal="">独立 AI 雅思写作练习平台。AI 评分为学习参考用的模拟估分，不代表 IELTS 官方成绩，也不保证实际考试结果。</p>
          </section>

          <section className="pricing-offer" aria-label="查看方案和付款" data-pricing-reveal="" data-pricing-spotlight="">
            <MembershipPurchase offers={offers} channels={channels} stripeReady={membershipStripeCheckoutEnabled()}
              signedIn={Boolean(user)} blocked={Boolean(isAdmin || membership?.suspended)} initialTier={initialTier} />
            {params.checkout === 'success' ? <p><Link href="/billing#orders">在会员中心查看到账状态</Link></p> : null}
            {membership?.active && destination ? <p><Link href={destination.href}>前往{destination.label}</Link></p> : null}
          </section>
        </div>

        <section className="pricing-faq" aria-labelledby="pricing-faq-title">
          <h2 id="pricing-faq-title" data-pricing-reveal="">常见问题</h2>
          <details><summary>30 天从何时开始？</summary><p>首次购买从到账确认时起生效。有效会员续购或升级后，新权益接续在已有权益到期之后。</p></details>
          <details><summary>如何管理已有的自动续费订阅？</summary><p>在<Link href="/billing#subscription-billing">会员中心</Link>打开历史订阅管理。取消下一期续费后，已付款权益仍可用至到期。</p></details>
          <details><summary>到期后还能查看以前的作文吗？</summary><p>登录后可以回看自己的作文与已有报告。新的 AI 批改、出题和识别需要有效会员。</p></details>
        </section>

        <footer className="pricing-footer"><nav aria-label="页脚导航"><Link href="/terms">服务条款与退款规则</Link><Link href="/privacy">隐私政策</Link><Link href="/support">帮助与反馈</Link></nav></footer>
      </div>
    </PricingMotion>
  )
}
