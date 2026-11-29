import { z } from 'zod'
import { json } from '@/lib/http'
import { getErrorExerciseKind, usableCorrection, type ErrorCategory } from '@/lib/error-notebook-types'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { requireActiveWebLicense } from '@/lib/web-license/auth'

const QuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(50000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  writingRecordId: z.string().uuid().optional(),
  excludeWritingRecordId: z.string().uuid().optional()
})

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const check = await requireActiveWebLicense()
  if (!check.ok) return json({ success: false, message: check.message }, { status: check.status })

  const id = z.string().uuid().safeParse((await params).id)
  const parsed = QuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!id.success || !parsed.success) return json({ success: false, message: '例句查询参数无效。' }, { status: 400 })

  const service = createSupabaseServiceRoleClient()
  const userId = check.user.id
  const { data: pattern, error: patternError } = await service
    .from('writing_error_patterns')
    .select('id, category, description')
    .eq('id', id.data)
    .eq('user_id', userId)
    .maybeSingle()

  if (patternError) return json({ success: false, message: '解析加载失败，请重试。' }, { status: 503 })
  if (!pattern) return json({ success: false, message: '这条错题已不存在。' }, { status: 404 })

  const { page, limit, writingRecordId, excludeWritingRecordId } = parsed.data
  const offset = (page - 1) * limit
  let occurrences = service.from('writing_error_occurrences')
    .select('*, source:writing_records!inner(title, submitted_at)', { count: 'exact' })
    .eq('error_pattern_id', id.data)
    .eq('is_redundant', false)
    .eq('user_id', userId)
    .eq('source.user_id', userId)

  if (writingRecordId) occurrences = occurrences.eq('writing_record_id', writingRecordId)
  if (excludeWritingRecordId) occurrences = occurrences.neq('writing_record_id', excludeWritingRecordId)
  const { data, error, count } = await occurrences
    .order('created_at', { ascending: false }).order('id').range(offset, offset + limit - 1)
  if (error) return json({ success: false, message: '例句加载失败，请重试。' }, { status: 503 })

  return json({
    success: true,
    description: writingRecordId || excludeWritingRecordId ? '' : pattern.description,
    occurrences: (data ?? []).map((row) => {
      const original = row.original_text ?? row.sentence_excerpt
      const verifiedOriginal = row.original_text ?? (original?.endsWith('…') ? null : original)
      const correction = row.exercise_kind === 'delete' ? null : usableCorrection(verifiedOriginal, row.correction)
      return {
        id: row.id,
        errorPatternId: row.error_pattern_id,
        userId: row.user_id,
        writingRecordId: row.writing_record_id,
        sentenceExcerpt: original,
        correction,
        explanation: row.explanation,
        kind: row.exercise_kind ?? (correction ? getErrorExerciseKind(pattern.category as ErrorCategory) : 'knowledge'),
        createdAt: row.created_at,
        sourceTitle: row.source?.title ?? null,
        sourceSubmittedAt: row.source?.submitted_at ?? null
      }
    }),
    total: count ?? 0, page, limit
  })
}
