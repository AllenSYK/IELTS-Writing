import { addDaysToDateKey } from '@/lib/date-utils'

export function validPlanDate(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function studyPlanWindow(today: string, requestedExamDate?: string | null) {
  const examDate = validPlanDate(requestedExamDate) && requestedExamDate >= today ? requestedExamDate : undefined
  const daysToExam = examDate ? Math.round((Date.parse(examDate) - Date.parse(today)) / 86_400_000) : null
  const days = daysToExam === null ? 28 : Math.min(84, Math.max(1, daysToExam))
  return { examDate, daysToExam, weeks: Math.ceil(days / 7), periodEnd: addDaysToDateKey(today, days - 1) }
}
