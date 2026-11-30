import { z } from 'zod'
import { assertTrustedAdminMutationRequest } from '@/lib/admin/trusted-origin'
import { adaptiveCalendar, adaptiveOverview, refreshAdaptivePlan } from '@/lib/adaptive-learning/server'
import { getBeijingDateKey, getDateKeyInTimeZone, LEARNING_TIME_ZONE } from '@/lib/date-utils'
import { validCalendarDate } from '@/lib/adaptive-learning/scoring'
import { json } from '@/lib/http'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { requireActiveWebLicense, getCurrentSupabaseUser } from '@/lib/web-license/auth'

export const maxDuration = 60
const Timezone = z.string().max(64).refine((zone) => {
  try { return Boolean(getDateKeyInTimeZone(new Date(0), zone)) } catch { return false }
})
const Search = z.object({
  view: z.enum(['plan','analysis']).default('plan'),
  timezone: Timezone.default(LEARNING_TIME_ZONE),
  range: z.enum(['7','14','30','all']).default('14'),
  month: z.string().regex(/^\d{4}-\d{2}$/).refine((month) => validCalendarDate(month + '-01')).optional()
})
const Settings = z.object({
  target: z.number().finite().min(1).max(9).multipleOf(.5),
  examDate: z.string().refine(validCalendarDate).nullable(),
  minutes: z.number().int().min(10).max(240),
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7).refine((days) => new Set(days).size === days.length),
  timezone: Timezone.default(LEARNING_TIME_ZONE)
})

export async function GET(request: Request) {
  const search = Search.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!search.success) return json({ message: '日期或时区无效。' }, { status: 400 })
  const { view, range, month } = search.data
  const check = view === 'plan' ? await requireActiveWebLicense() : null
  if (check && !check.ok) return json({ message: check.message }, { status: check.status })
  const user = check?.user ?? await getCurrentSupabaseUser()
  if (!user) return json({ message: '请先登录。' }, { status: 401 })

  try {
    const db = createSupabaseServiceRoleClient()
    let overview = await adaptiveOverview(db, user.id, LEARNING_TIME_ZONE, range)
    if (view === 'analysis') return json(overview)

    let refreshFailed = false
    if (overview.plan.needsRefresh) {
      refreshFailed = !await refreshAdaptivePlan(db, user.id, LEARNING_TIME_ZONE).catch(() => false)
      if (!refreshFailed) overview = await adaptiveOverview(db, user.id, LEARNING_TIME_ZONE, range)
    }
    const displayedMonth = month ?? overview.today.slice(0, 7)
    const tasks = await adaptiveCalendar(db, user.id, displayedMonth)
    return json({ ...overview, tasks, month: displayedMonth, refreshFailed })
  } catch (error) {
    const code = error instanceof Error ? error.message : ''
    if (code === 'PGRST202' || code === '42883') return json({ code: 'ADAPTIVE_SCHEMA_PENDING' }, { status: 404 })
    return json({ message: '暂时无法读取学习数据。' }, { status: 503 })
  }
}

export async function POST(request: Request) {
  try { assertTrustedAdminMutationRequest(request) }
  catch { return json({ message: '请求来源无效。' }, { status: 403 }) }
  const check = await requireActiveWebLicense()
  if (!check.ok) return json({ message: check.message }, { status: check.status })
  const settings = Settings.safeParse(await request.json().catch(() => null))
  if (!settings.success) return json({ message: '请选择有效的目标分、每天分钟和学习日。' }, { status: 400 })
  const today = getBeijingDateKey(new Date())
  if (settings.data.examDate && settings.data.examDate < today) {
    return json({ message: '请选择今天或之后的考试日期。' }, { status: 400 })
  }
  try {
    const db = createSupabaseServiceRoleClient()
    if (!await refreshAdaptivePlan(db, check.user.id, LEARNING_TIME_ZONE, { ...settings.data, timezone: LEARNING_TIME_ZONE })) {
      return json({ message: '学习任务刚刚更新，请保存一次。' }, { status: 409 })
    }
    return json({ success: true })
  } catch {
    return json({ message: '设置暂未保存，上一份有效规划仍可使用。' }, { status: 503 })
  }
}
