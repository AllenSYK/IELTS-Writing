import { PageFrame, PageHeading } from '@/components/ui/layout'
import type { Metadata } from 'next'
import Link from 'next/link'
import { BrandLogo } from '@/components/BrandLogo'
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
    <div className="pricing-shell">
      <div className="pricing-container">
        <header className="pricing-header">
          <BrandLogo size="sm" showName priority />
          <nav aria-label="会员页面导航">
            <Link className="ds-button ds-button--quiet" href={isAdmin ? '/admin' : user ? '/billing' : '/login?next=%2Fpricing'}>
              {isAdmin ? '管理后台' : user ? '会员中心' : '登录账号'}
            </Link>
            {gated && <LogoutButton />}
          </nav>
        </header>

        <PageFrame className="pricing-main">
          <PageHeading title="雅思写作会员" description="按次购买，到账后获得 30 天会员权益。支持 AI 写作批改、机考练习和学习复盘。" />
          <MembershipPurchase offers={offers} channels={channels} stripeReady={membershipStripeCheckoutEnabled()}
            signedIn={Boolean(user)} blocked={Boolean(isAdmin || membership?.suspended)} initialTier={initialTier} />
          {params.checkout === 'success' && <p><Link href="/billing#orders">在会员中心查看到账状态</Link></p>}
          {membership?.active && destination && <p><Link href={destination.href}>前往{destination.label}</Link></p>}

          <section className="pricing-faq" aria-labelledby="pricing-faq-title">
            <h2 id="pricing-faq-title">常见问题</h2>
            <details><summary>30 天从何时开始？</summary><p>首次购买从到账确认时起生效。有效会员续购或升级后，新权益接续在已有权益到期之后。</p></details>
            <details><summary>如何管理已有的自动续费订阅？</summary><p>在<Link href="/billing#subscription-billing">会员中心</Link>打开历史订阅管理。取消下一期续费后，已付款权益仍可用至到期。</p></details>
            <details><summary>到期后还能查看以前的作文吗？</summary><p>登录后可以回看自己的作文与已有报告。新的 AI 批改、出题和识别需要有效会员。</p></details>
          </section>
        </PageFrame>
        <footer className="pricing-footer"><nav aria-label="页脚导航"><Link href="/terms">服务条款与退款规则</Link><Link href="/privacy">隐私政策</Link><Link href="/support">帮助与反馈</Link></nav></footer>
      </div>
    </div>
  )
}
