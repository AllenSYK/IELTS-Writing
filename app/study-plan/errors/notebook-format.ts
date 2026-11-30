import { ErrorCategoryLabels, type ErrorNotebookPattern } from '@/lib/error-notebook-types'

export function notebookDate(value: string) {
  return new Date(value).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })
}

export function errorPatternTitle(pattern: ErrorNotebookPattern) {
  const category = ErrorCategoryLabels[pattern.category] ?? '其他'
  const title = pattern.title.trim()
  return title.toLowerCase() === pattern.category ? category : title || category
}

export function canPractice(pattern: ErrorNotebookPattern) {
  return !!pattern.exercise && pattern.status !== 'archived'
}
