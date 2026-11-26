import { z } from 'zod'
import { json } from '@/lib/http'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { requireActiveWebLicense } from '@/lib/web-license/auth'

const QuerySchema = z.object({
  category: z.string().min(1).max(50).optional(),
  status: z.enum(['active', 'improving', 'consolidating', 'mastered', 'archived']).optional(),
  sort: z.enum(['count', 'recent', 'mastery']).default('recent'),
  page: z.coerce.number().int().min(1).max(50000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  writingRecordId: z.string().uuid().optional(),
  due: z.literal('1').optional(),
  overview: z.literal('1').optional()
})

export async function GET(request: Request) {
  const check = await requireActiveWebLicense()
  if (!check.ok) return json({ success: false, message: check.message }, { status: check.status })

  const parsed = QuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!parsed.success) return json({ success: false, message: '筛选参数无效。' }, { status: 400 })

  const query = parsed.data
  const service = createSupabaseServiceRoleClient()
  const scope = { p_user_id: check.user.id, p_record_id: query.writingRecordId ?? null }
  const { data, error } = query.overview
    ? await service.rpc('get_error_notebook_overview', scope)
    : await service.rpc('list_error_notebook', {
      ...scope, p_category: query.category ?? null, p_status: query.status ?? null,
      p_sort: query.sort, p_due: Boolean(query.due), p_offset: (query.page - 1) * query.limit, p_limit: query.limit
    })

  if (error || !data) return json({ success: false, message: '错题本加载失败，请重试。' }, { status: 503 })

  return json({ success: true, ...data, page: query.page, limit: query.limit })
}
