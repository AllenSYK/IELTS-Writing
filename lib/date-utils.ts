export const LEARNING_TIME_ZONE = 'Asia/Shanghai'

export function getDateKeyInTimeZone(value: string | Date = new Date(), timeZone = LEARNING_TIME_ZONE): string {
  const date = typeof value === 'string' ? new Date(value) : value
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

export function getBeijingDateKey(value: string | Date = new Date()): string {
  return getDateKeyInTimeZone(value, LEARNING_TIME_ZONE)
}

export function getBeijingMonthKey(value: string | Date = new Date()): string {
  return getBeijingDateKey(value).slice(0, 7)
}

/** Returns 0 (Sunday) through 6 (Saturday) in Beijing Time (Asia/Shanghai). */
export function getBeijingWeekday(value: string | Date = new Date()): number {
  const key = getBeijingDateKey(value)
  return new Date(`${key}T00:00:00.000Z`).getUTCDay()
}

export function formatBeijingDate(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value
  if (Number.isNaN(date.getTime())) return typeof value === 'string' ? value : ''
  return getBeijingDateKey(date)
}

export function formatBeijingDateTime(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value
  if (Number.isNaN(date.getTime())) return typeof value === 'string' ? value : ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: LEARNING_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(date)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? ''
  const hour = part('hour') === '24' ? '00' : part('hour')
  return `${part('year')}-${part('month')}-${part('day')} ${hour}:${part('minute')}`
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const d = new Date(`${dateKey}T00:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
