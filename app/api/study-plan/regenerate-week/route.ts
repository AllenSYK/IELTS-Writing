import { getLearningTransferRestriction } from '@/lib/privacy-consents-server'
import { refreshRollingPlan } from '@/lib/study-plan/rolling'
import { json } from '@/lib/http'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { requireActiveWebLicense } from '@/lib/web-license/auth'
import { buildStudyPlanDiagnosis } from '@/lib/study-plan-diagnosis'
import { loadFullWritingRecordsForUser } from '@/lib/server-writing-records'
import { getDateKeyInTimeZone, addDaysToDateKey } from '@/lib/date-utils'
import { normalizeStudyPlanTaskType } from '@/lib/study-plan-types'

export async function POST() {
  const check = await requireActiveWebLicense()
  if (!check.ok) return json({ success: false, message: check.message }, { status: check.status })

  const restriction = await getLearningTransferRestriction(check.user.id)
  if (restriction) return restriction

  const service = createSupabaseServiceRoleClient()
  const userId = check.user.id

  const { data: activePlan } = await service
    .from('study_plans')
    .select('id, preferences_snapshot, adaptive_through')
    .eq('user_id', userId)
    .eq('status', 'active')
    .maybeSingle()

  if (!activePlan) {
    return json({ success: false, message: 'No active plan found' }, { status: 404 })
  }

  if (activePlan.adaptive_through) {
    try {
      const updated = await refreshRollingPlan(service, userId, 'calendar')
      return json({ success: true, updated, rolling: true })
    } catch {
      return json({ success: false, message: '暂时无法补排学习任务。' }, { status: 503 })
    }
  }

  const today = getDateKeyInTimeZone()
  const nextWeekStart = addDaysToDateKey(today, 7)
  const nextWeekEnd = addDaysToDateKey(nextWeekStart, 6)

  const { count: existingTasks } = await service
    .from('study_plan_tasks')
    .select('id', { count: 'exact', head: true })
    .eq('plan_id', activePlan.id)
    .gte('scheduled_date', nextWeekStart)

  if ((existingTasks ?? 0) > 0) {
    return json({ success: false, message: 'Next week tasks already exist' }, { status: 409 })
  }

  const records = await loadFullWritingRecordsForUser(service, userId).catch(() => [])
  const diagnosis = buildStudyPlanDiagnosis(records)

  const preferences = (activePlan.preferences_snapshot ?? {}) as Record<string, unknown>

  const tasks = buildFallbackNextWeekTasks(nextWeekStart, preferences, diagnosis)

  for (const task of tasks) {
    await service.from('study_plan_tasks').insert({
      plan_id: activePlan.id,
      user_id: userId,
      scheduled_date: task.scheduledDate,
      task_type: normalizeStudyPlanTaskType(task.taskType),
      source: task.source ?? 'built_in',
      title: task.title ?? '',
      description: task.description ?? '',
      focus_criteria: task.focusCriteria ?? [],
      focus_error_tags: task.focusErrorTags ?? [],
      estimated_minutes: task.estimatedMinutes ?? 40,
      difficulty: task.difficulty ?? 'medium',
      priority: task.priority ?? 2,
      generated_reason: task.generatedReason ?? '',
      writing_mode: task.writingMode ?? null,
      status: 'pending'
    })
  }

  await service
    .from('study_plans')
    .update({ period_end: nextWeekEnd })
    .eq('id', activePlan.id)

  return json({ success: true, tasksCreated: tasks.length })
}

function buildFallbackNextWeekTasks(
  startDate: string,
  preferences: Record<string, unknown>,
  diagnosis: ReturnType<typeof buildStudyPlanDiagnosis>
): Array<Record<string, unknown>> {
  const sessions = Math.min(7, Math.max(1, (preferences.sessionsPerWeek as number) ?? 4))
  const minutes = (preferences.minutesPerSession as number) ?? 45
  const tasks: Array<Record<string, unknown>> = []

  for (let i = 0; i < sessions; i++) {
    const date = addDaysToDateKey(startDate, i)
    const isTask1 = i % 3 === 0
    tasks.push({
      scheduledDate: date,
      taskType: isTask1 ? 'task1' : 'task2',
      source: 'built_in',
      title: isTask1 ? 'Task 1 写作训练' : 'Task 2 写作训练',
      description: isTask1 ? '完成一篇 Task 1 写作。' : '完成一篇 Task 2 写作。',
      focusCriteria: isTask1 ? ['Task Achievement'] : ['Task Response'],
      focusErrorTags: diagnosis.priorityErrorTags.slice(0, 2).map((t) => t.tag),
      estimatedMinutes: minutes,
      difficulty: 'medium',
      priority: 2,
      generatedReason: '保持训练频率',
      writingMode: isTask1 ? 'task1' : 'task2'
    })
  }

  return tasks
}
