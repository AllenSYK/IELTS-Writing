import { z } from 'zod'
import { json } from '@/lib/http'
import { announcementAudiences } from '@/lib/site-announcement'
import { adminApiError, requireAdminService } from '@/lib/web-license/admin-api'

const command = z.object({
  action: z.enum(['create', 'save', 'revise', 'publish', 'retire']),
  id: z.string().uuid().optional(),
  version: z.number().int().positive().optional(),
  title: z.string().trim().min(1).max(100).optional(),
  content: z.string().trim().min(1).max(6000).optional(),
  audience: z.enum(announcementAudiences).optional(),
  expiresAt: z.string().datetime().nullable().optional()
}).refine((body) => (body.action === 'create' || Boolean(body.id && body.version))
  && (['publish', 'retire'].includes(body.action) || Boolean(body.title && body.content && body.audience)))

export async function GET() {
  try {
    const { service } = await requireAdminService()
    const { data, error } = await service.rpc('admin_site_announcements')
    if (error) throw error
    return json({ items: data, observedAt: new Date().toISOString() })
  } catch (error) { return adminApiError(error, '无法加载公告。') }
}

export async function POST(request: Request) {
  try {
    const { user, service } = await requireAdminService(request)
    const parsed = command.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return json({ message: '请检查公告标题、正文和到期时间。' }, { status: 400 })
    const body = parsed.data
    const { data, error } = await service.rpc('admin_site_announcement', {
      p_admin: user.id, p_action: body.action, p_id: body.id ?? null, p_version: body.version ?? null,
      p_title: body.title ?? null, p_content: body.content ?? null, p_audience: body.audience ?? null,
      p_expires: body.expiresAt ?? null
    }).single()
    if (error?.code === '23514') return json({ message: '公告状态已变更，或设置的到期时间已过。' }, { status: 409 })
    if (error?.code === 'P0002') return json({ message: '未找到该公告。' }, { status: 404 })
    if (error) throw error
    return json({ item: data })
  } catch (error) { return adminApiError(error, '无法保存公告。') }
}
