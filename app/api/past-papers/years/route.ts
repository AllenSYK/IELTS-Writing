import { json } from '@/lib/http'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { requireActiveWebLicense } from '@/lib/web-license/auth'

export async function GET() {
  const check = await requireActiveWebLicense()
  if (!check.ok) return json({ success: false, message: check.message }, { status: check.status })
  const { data, error } = await createSupabaseServiceRoleClient().rpc('question_bank_years')
  if (error) return json({ success: false, message: '题库年份读取失败。' }, { status: 503 })
  return json({ success: true, years: data ?? [] })
}
