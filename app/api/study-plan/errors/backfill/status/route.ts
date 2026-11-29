import { json } from '@/lib/http'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { requireActiveWebLicense } from '@/lib/web-license/auth'
import { SubmittedWritingRecordFilter } from '@/lib/writing-record-persistence'

export async function GET() {
  const check = await requireActiveWebLicense()
  if (!check.ok) return json({ success: false, message: check.message }, { status: check.status })

  const service = createSupabaseServiceRoleClient()
  const userId = check.user.id

  const [totalRecords, errorPatterns, errorOccurrences, extractedRecords] = await Promise.all([
    service.from('writing_records').select('id', { count: 'exact', head: true })
      .eq('user_id', userId).or(SubmittedWritingRecordFilter),
    service.from('writing_error_patterns').select('id', { count: 'exact', head: true }).eq('user_id', userId),
    service.from('writing_error_occurrences').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('counts_toward_pattern', true),
    service.from('writing_records').select('id', { count: 'exact', head: true })
      .eq('user_id', userId).or(SubmittedWritingRecordFilter).not('error_extracted_at', 'is', null)
  ])
  if ([totalRecords, errorPatterns, errorOccurrences, extractedRecords].some((result) => result.error)) {
    return json({ success: false, message: '错题收录进度暂时无法读取。' }, { status: 503 })
  }
  const total = totalRecords.count ?? 0
  const extracted = extractedRecords.count ?? 0
  const remaining = Math.max(0, total - extracted)

  return json({
    success: true,
    totalRecords: total,
    extractedRecords: extracted,
    remainingRecords: remaining,
    errorPatterns: errorPatterns.count ?? 0,
    errorOccurrences: errorOccurrences.count ?? 0,
    isComplete: remaining === 0
  })
}
