import { z } from 'zod'
import {
  DefaultPromptSelection,
  normalizeTask1ChartType,
  normalizeTask1Subtype,
  normalizeTask2EssayType,
  normalizeTask2Topic,
  type PromptSelection
} from '@/lib/writing-options'
import type { WritingQuestion } from '@/lib/ielts-questions'
import type { WritingTaskType } from '@/lib/writing-records'
import { UserStorageSeparator, belongsToUserStorageKey, userScopedStorageKey } from '@/lib/user-storage'

export const DraftLimits: Record<WritingTaskType, number> = {
  task1: 20,
  task2: 20,
  mock: 10
}

export const DraftLimitErrorCodes: Record<WritingTaskType, string> = {
  task1: 'DRAFT_LIMIT_REACHED_TASK1',
  task2: 'DRAFT_LIMIT_REACHED_TASK2',
  mock: 'DRAFT_LIMIT_REACHED_FULL_TEST'
}

export const DraftErrorMessages: Record<string, string> = {
  DRAFT_LIMIT_REACHED_TASK1: 'Task 1 草稿已达到 20 份上限，请先继续或删除一份已有草稿。',
  DRAFT_LIMIT_REACHED_TASK2: 'Task 2 草稿已达到 20 份上限，请先继续或删除一份已有草稿。',
  DRAFT_LIMIT_REACHED_FULL_TEST: '完整模考草稿已达到 10 份上限，请先继续或删除一份已有草稿。',
  DAILY_DRAFT_DELETE_LIMIT_REACHED: '今日草稿删除次数已用完，请明日再试。',
  DRAFT_CONFLICT: '云端草稿已变更。当前作文已尝试保存在此设备，请从草稿列表查看并核对两个版本。',
  DRAFT_NOT_FOUND: '这份草稿不存在或已处理。',
  DRAFT_ACCESS_DENIED: '你没有权限访问这份草稿。',
  DRAFT_CREATE_FAILED: '草稿创建失败，请稍后重试。',
  DRAFT_UPDATE_FAILED: '草稿保存失败，请稍后重试。',
  DRAFT_DELETE_FAILED: '草稿删除失败，请稍后重试。'
}

const PromptSelectionSchema = z.object({
  task1ChartType: z.string().transform(normalizeTask1ChartType),
  task1Subtype: z.string().transform(normalizeTask1Subtype),
  task2EssayType: z.string().transform(normalizeTask2EssayType),
  task2Topic: z.string().transform(normalizeTask2Topic)
})

export const DraftTaskSchema = z.object({
  essay: z.string(),
  updatedAt: z.string(),
  wordCount: z.number().nonnegative(),
  questionId: z.string().optional(),
  chartSpec: z.record(z.string(), z.unknown()).optional(),
  processSpec: z.record(z.string(), z.unknown()).optional(),
  mapSpec: z.record(z.string(), z.unknown()).optional(),
  imageUrl: z.string().optional(),
  promptLead: z.string().optional(),
  promptDetail: z.string().optional(),
  questionType: z.string().optional(),
  trainingType: z.string().optional(),
  title: z.string().optional(),
  topic: z.string().optional(),
  generatedSource: z.enum(['ai', 'local-template', 'static-bank', 'user_upload']).optional(),
  structuredData: z.record(z.string(), z.unknown()).optional()
})

export type DraftTask = z.infer<typeof DraftTaskSchema>

const SingleDraftSchema = z.object({
  version: z.literal(2),
  kind: z.literal('single'),
  timed: z.boolean().optional(),
  selection: PromptSelectionSchema,
  remainingSeconds: z.number().nonnegative(),
  task: DraftTaskSchema,
  completed: z.boolean().optional(),
  completedAt: z.string().optional()
})

const FullTestDraftSchema = z.object({
  version: z.literal(2),
  kind: z.literal('full_test'),
  selection: PromptSelectionSchema,
  activeTask: z.enum(['task1', 'task2']),
  remainingSeconds: z.number().nonnegative(),
  task1: DraftTaskSchema,
  task2: DraftTaskSchema,
  completed: z.boolean().optional(),
  completedAt: z.string().optional()
})

export const ManagedDraftDataSchema = z.union([SingleDraftSchema, FullTestDraftSchema])
export type ManagedDraftData = z.infer<typeof ManagedDraftDataSchema>
export type SingleDraftData = z.infer<typeof SingleDraftSchema>
export type FullTestDraftData = z.infer<typeof FullTestDraftSchema>

export type DraftRecord = {
  id: string
  taskType: WritingTaskType
  draftData: ManagedDraftData
  createdAt: string
  updatedAt: string
}

export type DraftDeleteQuota = {
  timezone: 'Asia/Shanghai'
  dailyLimit: 8
  used: number
  remaining: number
  date: string
}

type DraftApiErrorPayload = {
  success?: boolean
  code?: string
  message?: string
}

export class DraftApiError extends Error {
  code: string
  status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.name = 'DraftApiError'
    this.code = code
    this.status = status
  }
}

function normalizedSelection(value: z.infer<typeof PromptSelectionSchema> | PromptSelection): PromptSelection {
  return {
    task1ChartType: normalizeTask1ChartType(value.task1ChartType),
    task1Subtype: normalizeTask1Subtype(value.task1Subtype),
    task2EssayType: normalizeTask2EssayType(value.task2EssayType),
    task2Topic: normalizeTask2Topic(value.task2Topic)
  }
}

export function normalizeManagedDraftData(value: unknown, taskType?: WritingTaskType): ManagedDraftData | null {
  const parsed = ManagedDraftDataSchema.safeParse(value)
  if (parsed.success) {
    return {
      ...parsed.data,
      selection: normalizedSelection(parsed.data.selection)
    } as ManagedDraftData
  }

  const legacy = DraftTaskSchema.safeParse(value)
  if (!legacy.success || !taskType || taskType === 'mock') return null
  return {
    version: 2,
    kind: 'single',
    selection: DefaultPromptSelection,
    remainingSeconds: taskType === 'task1' ? 20 * 60 : 40 * 60,
    task: legacy.data
  }
}

export function managedDraftHasContent(value: unknown, taskType?: WritingTaskType) {
  const draft = normalizeManagedDraftData(value, taskType)
  if (!draft || draft.completed) return false
  if (draft.kind === 'full_test') {
    return Boolean(draft.task1.essay.trim() || draft.task2.essay.trim())
  }
  return Boolean(draft.task.essay.trim())
}

export function emptyDraftTask(now = new Date().toISOString()): DraftTask {
  return {
    essay: '',
    updatedAt: now,
    wordCount: 0
  }
}

export function initialManagedDraft(
  mode: WritingTaskType,
  selection: PromptSelection = DefaultPromptSelection,
  now = new Date().toISOString()
): ManagedDraftData {
  if (mode === 'mock') {
    return {
      version: 2,
      kind: 'full_test',
      selection: normalizedSelection(selection),
      activeTask: 'task1',
      remainingSeconds: 60 * 60,
      task1: emptyDraftTask(now),
      task2: emptyDraftTask(now)
    }
  }

  return {
    version: 2,
    kind: 'single',
    selection: normalizedSelection(selection),
    remainingSeconds: mode === 'task1' ? 20 * 60 : 40 * 60,
    task: emptyDraftTask(now)
  }
}

export function draftTaskFromQuestion(
  essay: string,
  question: WritingQuestion | null,
  wordCount: number,
  updatedAt = new Date().toISOString()
): DraftTask {
  return {
    essay,
    updatedAt,
    wordCount: Math.max(0, wordCount),
    questionId: question?.id,
    chartSpec: question?.chartSpec as Record<string, unknown> | undefined,
    processSpec: question?.processSpec as Record<string, unknown> | undefined,
    mapSpec: question?.mapSpec as Record<string, unknown> | undefined,
    imageUrl: question?.image,
    promptLead: question?.promptLead,
    promptDetail: question?.promptDetail,
    questionType: question?.questionType,
    trainingType: question?.trainingType,
    title: question?.title,
    topic: question?.topic,
    generatedSource: question?.generatedSource,
    structuredData: question?.structuredData
  }
}

export function draftLocalStorageKey(userId: string, draftId: string) {
  return userScopedStorageKey(`${ManagedDraftStoragePrefix}${draftId}`, userId)
}

const ManagedDraftStoragePrefix = 'ielts-writing-managed-draft-'

export function writeLocalManagedDraft(userId: string, draftId: string, draftData: ManagedDraftData) {
  window.localStorage.setItem(draftLocalStorageKey(userId, draftId), JSON.stringify(draftData))
}

export function readLocalManagedDraft(userId: string, draftId: string) {
  try {
    const raw = window.localStorage.getItem(draftLocalStorageKey(userId, draftId))
    if (!raw) return null
    return normalizeManagedDraftData(JSON.parse(raw))
  } catch {
    return null
  }
}

export function removeLocalManagedDraft(userId: string, draftId: string) {
  window.localStorage.removeItem(draftLocalStorageKey(userId, draftId))
}

async function parseDraftResponse<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({})) as DraftApiErrorPayload & T
  if (!response.ok) {
    const code = payload.code || 'DRAFT_UPDATE_FAILED'
    throw new DraftApiError(code, payload.message || DraftErrorMessages[code] || '草稿操作失败。', response.status)
  }
  return payload
}

export function createDraftRequestId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `draft-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

export function stageLocalManagedDraft(userId: string, draftId: string, taskType: WritingTaskType, draft: ManagedDraftData, remoteUpdatedAt?: string | null) {
  const snapshot = JSON.stringify({ ...draft, pendingTaskType: taskType, remoteUpdatedAt })
  window.localStorage.setItem(draftLocalStorageKey(userId, draftId), snapshot)
  return snapshot
}

export async function fetchManagedDraft(userId: string, draftId: string) {
  let pending = false
  let localRevision: string | null = null
  const local = readLocalManagedDraft(userId, draftId)
  try {
    const metadata = JSON.parse(window.localStorage.getItem(draftLocalStorageKey(userId, draftId)) || '{}')
    pending = Boolean(metadata.pendingTaskType)
    localRevision = typeof metadata.remoteUpdatedAt === 'string' ? metadata.remoteUpdatedAt : null
  } catch { /* Local storage may be unavailable. */ }
  const recovery = { draft: local, remoteUpdatedAt: localRevision }
  if (!window.navigator.onLine) return recovery

  try {
    const response = await fetch(`/api/user/writing-drafts?id=${encodeURIComponent(draftId)}`, { cache: 'no-store' })
    const payload = await parseDraftResponse<{ success: true; draft: DraftRecord | null }>(response)
    if (!payload.draft || (pending && local && managedDraftHasContent(local))) return recovery
    const { draftData, updatedAt } = payload.draft
    try {
      window.localStorage.setItem(draftLocalStorageKey(userId, draftId), JSON.stringify({ ...draftData, remoteUpdatedAt: updatedAt }))
    } catch { /* Cloud copy is still available. */ }
    return { draft: draftData, remoteUpdatedAt: updatedAt }
  } catch {
    return recovery
  }
}

export async function listManagedDrafts() {
  const response = await fetch('/api/user/writing-drafts', { cache: 'no-store' })
  return parseDraftResponse<{
    success: true
    drafts: DraftRecord[]
    quota: DraftDeleteQuota
  }>(response)
}

export type DraftListItem = {
  id: string
  taskType: WritingTaskType
  createdAt: string
  updatedAt: string
  title?: string | null
  wordCount?: number
  preview?: string | null
  localOnly?: boolean
  pendingSync?: boolean
  sameContentAs?: string
}

export function listLocalPendingDrafts(userId: string, emptyCloudDrafts: DraftListItem[] = []): DraftListItem[] {
  const emptyById = new Map(emptyCloudDrafts.map((draft) => [draft.id, draft]))
  try {
    return Object.keys(window.localStorage).flatMap((key) => {
      if (!key.startsWith(ManagedDraftStoragePrefix) || !belongsToUserStorageKey(key, userId)) return []
      const id = key.slice(ManagedDraftStoragePrefix.length, -`${UserStorageSeparator}${userId}`.length)
      const raw = window.localStorage.getItem(key)
      if (!raw) return []
      try {
        const value = JSON.parse(raw)
        const taskType = emptyById.get(id)?.taskType ?? value?.pendingTaskType
        if (taskType !== 'task1' && taskType !== 'task2' && taskType !== 'mock') return []
        const draft = normalizeManagedDraftData(value, taskType)
        if (!draft || !managedDraftHasContent(draft, taskType)) return []
        const updatedAt = draft.kind === 'single'
          ? draft.task.updatedAt
          : (draft.task1.updatedAt > draft.task2.updatedAt ? draft.task1.updatedAt : draft.task2.updatedAt)
        return [{
          id, taskType, createdAt: updatedAt, updatedAt, localOnly: true,
          ...draftListItemDisplay(draft, taskType)
        }]
      } catch {
        return []
      }
    })
  } catch {
    return []
  }
}

export function draftListItemDisplay(draftData: ManagedDraftData, taskType: WritingTaskType): {
  title: string
  wordCount: number
  preview: string
} {
  const extractPreview = (essay: string) => essay.trim().replace(/\s+/g, ' ').slice(0, 90)
  if (draftData.kind === 'full_test') {
    const title = draftData.task1.title || draftData.task2.title || '完整模考草稿'
    const wordCount = draftData.task1.wordCount + draftData.task2.wordCount
    const preview = extractPreview(draftData.task2.essay || draftData.task1.essay)
    return { title, wordCount, preview }
  }
  const title = draftData.task.title || (taskType === 'task1' ? 'Task 1 草稿' : 'Task 2 草稿')
  return {
    title,
    wordCount: draftData.task.wordCount,
    preview: extractPreview(draftData.task.essay)
  }
}

export async function listDraftsLightweight(userId?: string): Promise<DraftListItem[]> {
  const response = await fetch('/api/user/writing-drafts/list', { cache: 'no-store' })
  const data = await response.json().catch(() => ({})) as { success?: boolean; drafts?: DraftListItem[]; emptyDrafts?: DraftListItem[]; message?: string }
  if (!response.ok || !data.success) {
    throw new Error(data.message || '草稿列表读取失败，请稍后重试。')
  }
  const drafts = data.drafts ?? []
  if (!userId) return drafts
  const cloudIds = new Set(drafts.map(({ id }) => id))
  const pending = listLocalPendingDrafts(userId, data.emptyDrafts)
  const pendingIds = new Set(pending.map(({ id }) => id))
  const local = pending.filter(({ id }) => !cloudIds.has(id))
  return [...local, ...drafts.map((draft) => ({ ...draft, pendingSync: pendingIds.has(draft.id) }))]
}

export async function deleteManagedDrafts(userId: string, ids: string[]) {
  const response = await fetch('/api/user/writing-drafts', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids })
  })
  const payload = await parseDraftResponse<{ success: true; quota: DraftDeleteQuota }>(response)
  for (const id of ids) removeLocalManagedDraft(userId, id)
  return payload
}

export async function fetchDraftDeleteQuota(): Promise<DraftDeleteQuota> {
  const emptyQuota: DraftDeleteQuota = {     timezone: 'Asia/Shanghai',
    dailyLimit: 8,
    used: 0,
    remaining: 8,
    date: '' }
  try {
    const response = await fetch('/api/user/writing-drafts/quota', { cache: 'no-store' })
    const data = await response.json().catch(() => ({})) as { success?: boolean; quota?: DraftDeleteQuota }
    if (!response.ok || !data.success) return emptyQuota
    return data.quota ?? emptyQuota
  } catch {
    return emptyQuota
  }
}

export async function saveManagedDraft(
  userId: string,
  draftId: string,
  taskType: WritingTaskType,
  draft: ManagedDraftData,
  options?: { keepalive?: boolean; restoreMissing?: boolean; remoteUpdatedAt?: string | null }
) {
  let localSaved = false
  let storageKey: string | undefined
  let snapshot: string | undefined
  try {
    storageKey = draftLocalStorageKey(userId, draftId)
    snapshot = stageLocalManagedDraft(userId, draftId, taskType, draft, options?.remoteUpdatedAt)
    localSaved = true
  } catch {
    // Cloud sync can still succeed when browser storage is unavailable or full.
  }
  if (!window.navigator.onLine && localSaved) return { success: false as const, offline: true as const }

  try {
    const response = await fetch('/api/user/writing-drafts', {
      headers: { 'Content-Type': 'application/json' },
      keepalive: options?.keepalive,
      signal: options?.keepalive ? undefined : AbortSignal.timeout(15_000),
      method: 'PUT',
      body: JSON.stringify({ id: draftId, taskType, draft, allowCreate: options?.restoreMissing === true, remoteUpdatedAt: options?.remoteUpdatedAt ?? null })
    })
    const payload = await parseDraftResponse<{ success: true; draft: DraftRecord }>(response)
    try {
      if (storageKey && window.localStorage.getItem(storageKey) === snapshot) {
        window.localStorage.setItem(storageKey, JSON.stringify({ ...draft, remoteUpdatedAt: payload.draft.updatedAt }))
      }
    } catch {
      // A storage failure cannot undo a successful cloud save.
    }
    return { ...payload, offline: false as const }
  } catch (caught) {
    const error = caught instanceof DraftApiError ? caught : new DraftApiError('DRAFT_UPDATE_FAILED', DraftErrorMessages.DRAFT_UPDATE_FAILED, 0)
    return { success: false as const, offline: false as const, error, localSaved }
  }
}

export async function deleteManagedDraft(userId: string, draftId: string) {
  const response = await fetch(`/api/user/writing-drafts?id=${encodeURIComponent(draftId)}`, {
    method: 'DELETE'
  })
  const payload = await parseDraftResponse<{
    success: true
    quota: DraftDeleteQuota
  }>(response)
  removeLocalManagedDraft(userId, draftId)
  return payload
}

export function draftDisplayTitle(record: DraftRecord) {
  if (record.draftData.kind === 'full_test') {
    return record.draftData.task1.title || record.draftData.task2.title || '完整模考草稿'
  }
  return record.draftData.task.title || (record.taskType === 'task1' ? 'Task 1 草稿' : 'Task 2 草稿')
}

export function draftTotalWords(record: DraftRecord) {
  return record.draftData.kind === 'full_test'
    ? record.draftData.task1.wordCount + record.draftData.task2.wordCount
    : record.draftData.task.wordCount
}

export function draftRemainingSeconds(record: DraftRecord) {
  return Math.max(0, record.draftData.remainingSeconds)
}
