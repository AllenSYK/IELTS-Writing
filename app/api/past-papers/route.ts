import { z } from 'zod'
import { json } from '@/lib/http'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { requireActiveWebLicense } from '@/lib/web-license/auth'
import { PastPaperSourceFilterValues } from '@/lib/past-paper-types'
import { Day } from '@/lib/question-bank/source-metadata'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const Filter = z.string().trim().max(100).optional()
const QuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(24).default(12),
  taskType: Filter,
  frequencyLevel: Filter,
  sourceType: Filter,
  task1VisualType: Filter,
  task2QuestionType: Filter,
  topic: Filter,
  year: z.coerce.number().int().min(1980).max(2200).optional(),
  search: z.string().trim().max(200).optional(),
  examSession: Filter,
  examMode: Filter,
  region: Filter,
  completeness: Filter,
  examDateFrom: Day.optional(),
  examDateTo: Day.optional(),
  sort: z.enum(['random', 'newest', 'frequency', 'difficulty_asc', 'difficulty_desc']).default('random'),
  seed: z.string().max(64).optional()
})

export async function GET(request: Request) {
  const check = await requireActiveWebLicense()
  if (!check.ok) return json({ success: false, message: check.message }, { status: check.status })

  const parsed = QuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!parsed.success) return json({ success: false, message: '筛选条件格式无效。' }, { status: 400 })
  const { page, pageSize, sort, seed, sourceType, ...fields } = parsed.data
  const filters: Record<string, unknown> = Object.fromEntries(Object.entries(fields).filter(([, value]) => value && value !== 'all'))
  if (sourceType && sourceType !== 'all') {
    filters.sourceTypes = Object.hasOwn(PastPaperSourceFilterValues, sourceType) ? PastPaperSourceFilterValues[sourceType] : [sourceType]
  }

  const service = createSupabaseServiceRoleClient()
  const { data, error } = await service.rpc('browse_question_bank', {
    p_filters: filters, p_page: page, p_size: pageSize, p_sort: sort, p_seed: seed ?? null
  })
  if (error) return json({ success: false, message: '题库读取失败，请稍后重试。' }, { status: 503 })
  return json({ success: true, ...data, page, pageSize, sort, seed: seed ?? null })
}
