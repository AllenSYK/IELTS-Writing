export function stripePaymentUrl(value: string, host?: 'checkout.stripe.com' | 'billing.stripe.com') {
  const url = new URL(value)
  if (url.protocol !== 'https:' || !['checkout.stripe.com', 'billing.stripe.com'].includes(url.hostname) || (host && url.hostname !== host) || url.port || url.username || url.password) {
    throw new Error('支付跳转地址无效，请稍后重试。')
  }
  return url.href
}
