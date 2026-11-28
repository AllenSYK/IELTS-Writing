import { z } from 'zod'

export const WebSource = z.string().max(2048).url().refine((value) => {
  const url = new URL(value)
  return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
}, '来源链接必须使用 HTTP 或 HTTPS。')
export const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(value)
}, '日期无效。')

export function safeSourceUrl(value: unknown): string | undefined {
  const parsed = WebSource.safeParse(value)
  return parsed.success ? parsed.data : undefined
}
