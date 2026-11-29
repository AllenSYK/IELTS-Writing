import { z } from 'zod'
import { json } from '@/lib/http'
import { createSupabaseServerClient, createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { assertTrustedAdminMutationRequest, checkActiveWebLicenseForUser } from '@/lib/web-license/auth'
import { isAnnouncementPage } from '@/lib/site-announcement'

const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('claim'), pathname: z.string().max(100) }),
  z.object({ action: z.literal('ack'), id: z.string().uuid(), version: z.number().int().positive(), read: z.boolean() })
])

export async function POST(request: Request) {
  try {
    assertTrustedAdminMutationRequest(request)
    const body = command.safeParse(await request.json().catch(() => null))
    if (!body.success) return json({ message: '公告请求无效。' }, { status: 400 })
    const { data } = await (await createSupabaseServerClient()).auth.getClaims()
    const claims = data?.claims
    if (!claims?.sub || !z.string().uuid().safeParse(claims.session_id).success) {
      return json({ message: '请先登录。' }, { status: 401 })
    }
    const service = createSupabaseServiceRoleClient()
    if (body.data.action === 'ack') {
      const { data: saved, error } = await service.rpc('ack_site_announcement', {
        p_user: claims.sub, p_id: body.data.id, p_version: body.data.version, p_read: body.data.read
      })
      if (error) throw error
      return saved ? json({ success: true }) : json({ message: '找不到该公告记录。' }, { status: 404 })
    }
    const referer = request.headers.get('referer')
    const pathname = body.data.pathname
    const referrerUrl = referer ? new URL(referer) : null
    if (!isAnnouncementPage(pathname) || (referrerUrl && (referrerUrl.pathname !== pathname || referrerUrl.search))) {
      return json({ announcement: null })
    }
    const access = await checkActiveWebLicenseForUser({ id: claims.sub, email: null, phone: null })
    const { data: rows, error } = await service.rpc('claim_site_announcement', {
      p_user: claims.sub, p_session: claims.session_id, p_member: access.ok
    })
    if (error) throw error
    return json({ announcement: rows?.[0] ?? null })
  } catch (error) {
    if (error instanceof Response) return json({ message: '公告请求未获授权。' }, { status: error.status })
    return json({ message: '公告暂时无法读取或保存。' }, { status: 503 })
  }
}
