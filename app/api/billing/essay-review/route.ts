import { z } from 'zod'
import { assertTrustedAdminMutationRequest } from '@/lib/admin/trusted-origin'
import { essayReviewOffer } from '@/lib/billing/essay-review-offer'
import { startEssayReviewCheckout } from '@/lib/billing/essay-review'
import { checkoutOrigin } from '@/lib/billing/stripe'
import { checkRateLimit, getClientIp } from '@/lib/rate-limit'

export const runtime = 'nodejs'

function redirectTo(location: string) {
  return new Response(null, { status: 303, headers: { Location: location, 'Cache-Control': 'no-store' } })
}

export async function POST(request: Request) {
  try {
    assertTrustedAdminMutationRequest(request)
  } catch (error) {
    if (error instanceof Response) return error
    throw error
  }
  const attempt = z.string().uuid().safeParse((await request.formData().catch(() => null))?.get('attempt'))
  if (!attempt.success) return redirectTo(`${essayReviewOffer.path}?checkout=error`)
  try {
    const limit = await checkRateLimit(`essay-review-checkout:${getClientIp(request)}`, { maxRequests: 10, windowSeconds: 60 })
    if (!limit.allowed) return redirectTo(`${essayReviewOffer.path}?checkout=rate-limited`)
    return redirectTo(await startEssayReviewCheckout(checkoutOrigin(request), attempt.data))
  } catch (error) {
    console.error('[essay-review checkout]', { type: error instanceof Error ? error.name : 'unknown' })
    return redirectTo(`${essayReviewOffer.path}?checkout=error`)
  }
}
