import { z } from 'zod'
import { json } from '@/lib/http'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { getCurrentSupabaseUser } from '@/lib/web-license/auth'
import { PrivacyPolicyVersion } from '@/lib/legal-content'
import { loadPrivacyConsents } from '@/lib/privacy-consents-server'

const ChangeSchema = z.object({
  consentType: z.literal('cross_border_transfer'),
  confirmed: z.literal(true)
})

export async function GET() {
  const user = await getCurrentSupabaseUser()
  if (!user) return json({ success: false, message: '请先登录。' }, { status: 401 })
  try {
    const consents = await loadPrivacyConsents(user.id)
    return json({ success: true, consents, currentPolicyVersion: PrivacyPolicyVersion })
  } catch {
    return json({ success: false, message: '隐私授权读取失败，请稍后重试。' }, { status: 500 })
  }
}

async function changeConsent(request: Request, granted: boolean) {
  const user = await getCurrentSupabaseUser()
  if (!user) return json({ success: false, message: '请先登录。' }, { status: 401 })
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return json({ success: false, message: '请使用设置页面提交确认。' }, { status: 415 })
  }

  if (!ChangeSchema.safeParse(await request.json().catch(() => null)).success) {
    return json({ success: false, message: '请确认跨境传输授权操作。' }, { status: 400 })
  }
  const service = createSupabaseServiceRoleClient()
  const { error } = await service.rpc('change_learning_transfer_consent', {
    p_user_id: user.id,
    p_granted: granted,
    p_version: PrivacyPolicyVersion
  })
  if (error) return json({ success: false, message: '隐私授权更新失败，请稍后重试。' }, { status: 500 })
  return GET()
}

export async function POST(request: Request) {
  return changeConsent(request, true)
}

export async function PATCH(request: Request) {
  return changeConsent(request, false)
}
