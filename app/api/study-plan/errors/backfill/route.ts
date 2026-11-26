import { json } from '@/lib/http'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { requireActiveWebLicense } from '@/lib/web-license/auth'
import { storeWritingErrors } from '@/lib/error-notebook-persistence'
import { SubmittedWritingRecordFilter, WritingRecordSelect, writingRecordFromRow, type WritingRecordRow } from '@/lib/writing-record-persistence'

const BATCH_SIZE = 3

export async function POST() {
  const check = await requireActiveWebLicense()
  if (!check.ok) return json({ success: false, message: check.message }, { status: check.status })

  const service = createSupabaseServiceRoleClient()
  const userId = check.user.id
  const [all, pending] = await Promise.all([
    service.from('writing_records').select('id', { count: 'exact', head: true })
      .eq('user_id', userId).or(SubmittedWritingRecordFilter),
    service.from('writing_records').select(WritingRecordSelect, { count: 'exact' })
      .eq('user_id', userId).or(SubmittedWritingRecordFilter).is('error_extracted_at', null)
      .order('submitted_at', { ascending: false }).order('id').limit(BATCH_SIZE)
      .overrideTypes<WritingRecordRow[], { merge: false }>()
  ])
  if (all.error || pending.error) return json({ success: false, message: '待收录写作读取失败。' }, { status: 503 })

  const outcomes = await Promise.allSettled((pending.data ?? []).map(async (row) => {
    const record = writingRecordFromRow(row)
    if (!record) throw new Error('无法读取写作批改记录。')
    await storeWritingErrors(service, userId, record, row.updated_at)
  }))
  const processed = outcomes.filter((result) => result.status === 'fulfilled').length
  return json({
    success: true,
    totalEligible: all.count ?? 0,
    processed,
    remaining: Math.max(0, (pending.count ?? 0) - processed),
    failed: outcomes.length - processed
  })
}
