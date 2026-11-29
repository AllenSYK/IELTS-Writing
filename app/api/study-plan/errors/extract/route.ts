import { z } from 'zod'
import { json } from '@/lib/http'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { requireActiveWebLicense } from '@/lib/web-license/auth'
import type { ErrorCollectionStatus } from '@/lib/error-notebook-types'
import { storeWritingErrors } from '@/lib/error-notebook-persistence'
import { SubmittedWritingRecordFilter, WritingRecordSelect, writingRecordFromRow, type WritingRecordRow } from '@/lib/writing-record-persistence'

const ExtractSchema = z.object({ writingRecordId: z.string().uuid() })

export async function GET(request: Request) {
  const check = await requireActiveWebLicense()
  if (!check.ok) return json({ success: false, message: check.message }, { status: check.status })

  const parsed = ExtractSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!parsed.success) return json({ success: false, message: '写作记录编号无效。' }, { status: 400 })

  const service = createSupabaseServiceRoleClient()
  const userId = check.user.id
  const recordId = parsed.data.writingRecordId
  const [record, occurrences] = await Promise.all([
    service.from('writing_records').select('error_extracted_at, error_extraction_failed_at')
      .eq('id', recordId).eq('user_id', userId).or(SubmittedWritingRecordFilter).maybeSingle(),
    service.from('writing_error_occurrences').select('id', { count: 'exact', head: true })
      .eq('writing_record_id', recordId).eq('user_id', userId).eq('is_redundant', false)
  ])
  if (record.error || occurrences.error) {
    return json({ success: false, message: '无法读取收录状态，请重试。' }, { status: 503 })
  }
  if (!record.data) return json({ success: false, message: '未找到对应写作记录。' }, { status: 404 })

  const total = occurrences.count ?? 0
  const status: ErrorCollectionStatus['status'] = record.data.error_extracted_at ? total > 0 ? 'collected' : 'empty'
    : record.data.error_extraction_failed_at ? 'failed' : 'pending'
  return json({ success: true, status, total })
}

export async function POST(request: Request) {
  const check = await requireActiveWebLicense()
  if (!check.ok) return json({ success: false, message: check.message }, { status: check.status })
  const body = ExtractSchema.safeParse(await request.json().catch(() => null))
  if (!body.success) return json({ success: false, message: '写作记录编号无效。' }, { status: 400 })

  const service = createSupabaseServiceRoleClient()
  const { data, error } = await service.from('writing_records').select(WritingRecordSelect)
    .eq('id', body.data.writingRecordId).eq('user_id', check.user.id).or(SubmittedWritingRecordFilter).maybeSingle()
    .overrideTypes<WritingRecordRow | null, { merge: false }>()
  if (error) return json({ success: false, message: '写作记录读取失败。' }, { status: 500 })
  if (!data) return json({ success: false, message: '未找到对应写作记录。' }, { status: 404 })
  const record = writingRecordFromRow(data)
  if (!record) return json({ success: false, message: '无法读取这份批改记录。' }, { status: 422 })

  try {
    return json({ success: true, ...await storeWritingErrors(service, check.user.id, record, data.updated_at) })
  } catch {
    return json({ success: false, message: '错题收录失败，请稍后重试。' }, { status: 503 })
  }
}
