import type { SupabaseClient } from '@supabase/supabase-js'
import { extractErrorsFromRecord } from '@/lib/error-extraction'
import type { WritingRecord } from '@/lib/writing-record-types'

export async function storeWritingErrors(service: SupabaseClient, userId: string, record: WritingRecord, updatedAt?: string) {
  const errors = extractErrorsFromRecord(record)
  const { data, error } = await service.rpc('save_writing_error_occurrences', {
    p_user_id: userId, p_record_id: record.id, p_errors: errors, p_expected_updated_at: updatedAt
  })
  if (error || !data) {
    if (error?.code !== 'PT409') {
      const failure = service.from('writing_records').update({ error_extraction_failed_at: new Date().toISOString() })
        .eq('id', record.id).eq('user_id', userId).is('error_extracted_at', null)
      await (updatedAt ? failure.eq('updated_at', updatedAt) : failure)
    }
    throw error ?? new Error('Missing error extraction result')
  }
  return data as { extracted: number; total: number; alreadyExtracted: boolean }
}
