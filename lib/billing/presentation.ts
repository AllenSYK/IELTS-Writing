import type Stripe from 'stripe'
import { BRAND_NAME } from '@/lib/brand'

export const CHECKOUT_BENEFITS = 'AI写作批改与四项评分反馈 · Task 1 / Task 2练习与完整模考 · 学习规划、错题本及能力分析 · 历史作文与学习记录'

export function checkoutPresentation(origin: string): Pick<Stripe.Checkout.SessionCreateParams, 'branding_settings' | 'locale'> {
  return {
    locale: 'zh',
    branding_settings: {
      display_name: BRAND_NAME,
      icon: { type: 'url', url: `${origin}/brand/kongyumeng-logo.png` },
      background_color: '#f1f5fb',
      button_color: '#0058bc',
      border_style: 'rounded',
      font_family: 'noto_sans'
    }
  }
}

export function checkoutProductImage(origin: string) {
  return `${origin}/brand/writing-membership.png`
}
