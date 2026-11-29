import { getLearningTransferRestriction } from '@/lib/privacy-consents-server'
import { z } from 'zod'
import { json } from '@/lib/http'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { getCurrentSupabaseUser } from '@/lib/web-license/auth'
import {
  DraftErrorMessages,
  managedDraftHasContent,
  ManagedDraftDataSchema,
  normalizeManagedDraftData,
  type DraftDeleteQuota,
  type DraftRecord
} from '@/lib/writing-drafts'
import { validateMapSchemaStrict, MapSchemaValidationError } from '@/lib/validators/mapSchema'
import type { WritingTaskType } from '@/lib/writing-records'

/**
 * Validate any mapSpec fields within draft data at the API write boundary.
 * Rejects V1 schemas; only V2 is allowed to be persisted.
 */
function validateDraftMapSpecs(draft: unknown): { ok: true } | { ok: false; message: string } {
  if (!draft || typeof draft !== 'object') return { ok: true }
  const d = draft as Record<string, unknown>

  // Check task, task1, task2 fields for mapSpec
  for (const key of ['task', 'task1', 'task2']) {
    const task = d[key]
    if (!task || typeof task !== 'object') continue
    const t = task as Record<string, unknown>
    if (!t.mapSpec || typeof t.mapSpec !== 'object') continue

    try {
      validateMapSchemaStrict(t.mapSpec)
    } catch (err) {
      const code = err instanceof MapSchemaValidationError ? err.code : 'INVALID_MAP_SCHEMA'
      return {
        ok: false,
        message: `Draft contains invalid map schema in ${key}: ${code} - ${err instanceof Error ? err.message : 'unknown'}`
      }
    }
  }

  return { ok: true }
}

const TaskTypeSchema = z.enum(['task1', 'task2', 'mock'])

const CreateDraftSchema = z.object({
  id: z.string().min(1).max(180),
  requestId: z.string().min(1).max(180),
  taskType: TaskTypeSchema,
  draft: ManagedDraftDataSchema
})

const UpdateDraftSchema = z.object({
  id: z.string().min(1).max(180),
  taskType: TaskTypeSchema,
  draft: ManagedDraftDataSchema
})

const CompleteDraftSchema = z.object({
  id: z.string().min(1).max(180),
  recordId: z.string().min(1).max(180),
  action: z.literal('complete')
})

const KnownErrorCodes = [
  'DRAFT_LIMIT_REACHED_TASK1',
  'DRAFT_LIMIT_REACHED_TASK2',
  'DRAFT_LIMIT_REACHED_FULL_TEST',
  'DAILY_DRAFT_DELETE_LIMIT_REACHED',
  'DRAFT_NOT_FOUND',
  'DRAFT_CONFLICT',
  'DRAFT_ACCESS_DENIED',
  'DRAFT_CREATE_FAILED',
  'DRAFT_UPDATE_FAILED',
  'DRAFT_DELETE_FAILED'
] as const

type DraftRow = {
  id: string
  task_type: WritingTaskType
  draft_data: unknown
  created_at: string
  updated_at: string
}

function errorCode(error: unknown, fallback: string) {
  const source = error && typeof error === 'object'
    ? `${'message' in error ? String(error.message) : ''} ${'details' in error ? String(error.details) : ''}`
    : String(error || '')
  return KnownErrorCodes.find((code) => source.includes(code)) || fallback
}

function errorStatus(code: string) {
  if (code.startsWith('DRAFT_LIMIT_REACHED') || code === 'DRAFT_CONFLICT') return 409
  if (code === 'DAILY_DRAFT_DELETE_LIMIT_REACHED') return 429
  if (code === 'DRAFT_NOT_FOUND') return 404
  if (code === 'DRAFT_ACCESS_DENIED') return 403
  return 500
}

function draftError(code: string, status = errorStatus(code)) {
  return json({
    success: false,
    code,
    message: DraftErrorMessages[code] || '草稿操作失败，请稍后重试。'
  }, { status })
}

function mapDraftRow(row: DraftRow): DraftRecord | null {
  const draftData = normalizeManagedDraftData(row.draft_data, row.task_type)
  if (!draftData || !managedDraftHasContent(draftData, row.task_type)) return null
  return {
    id: row.id,
    taskType: row.task_type,
    draftData,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function normalizeQuota(value: unknown): DraftDeleteQuota {
  const input = value && typeof value === 'object' ? value as Partial<DraftDeleteQuota> : {}
  return {
    timezone: 'Asia/Shanghai',
    dailyLimit: 8,
    used: Math.max(0, Number(input.used) || 0),
    remaining: Math.max(0, Math.min(8, Number(input.remaining) || 0)),
    date: typeof input.date === 'string' ? input.date : ''
  }
}

export async function GET(request: Request) {
  const user = await getCurrentSupabaseUser()
  if (!user) return json({ success: false, code: 'DRAFT_ACCESS_DENIED', message: '请先登录' }, { status: 401 })

  const id = new URL(request.url).searchParams.get('id')
  const supabase = await createSupabaseServerClient()

  if (id) {
    const { data, error } = await supabase
      .from('writing_drafts')
      .select('id, task_type, draft_data, created_at, updated_at')
      .eq('user_id', user.id)
      .eq('id', id)
      .maybeSingle()

    if (error) return draftError('DRAFT_UPDATE_FAILED')
    const draftData = data ? normalizeManagedDraftData((data as DraftRow).draft_data, (data as DraftRow).task_type) : null
    return json({
      success: true,
      draft: data && draftData && !draftData.completed
        ? {
            id: (data as DraftRow).id,
            taskType: (data as DraftRow).task_type,
            draftData,
            createdAt: (data as DraftRow).created_at,
            updatedAt: (data as DraftRow).updated_at
          } satisfies DraftRecord
        : null
    })
  }

  const [{ data, error }, quotaResult] = await Promise.all([
    supabase
      .from('writing_drafts')
      .select('id, task_type, draft_data, created_at, updated_at')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false }),
    supabase.rpc('get_writing_draft_delete_quota')
  ])

  if (error || quotaResult.error) return draftError('DRAFT_UPDATE_FAILED')

  const drafts = ((data || []) as DraftRow[])
    .map(mapDraftRow)
    .filter((draft): draft is DraftRecord => Boolean(draft))

  return json({
    success: true,
    drafts,
    quota: normalizeQuota(quotaResult.data)
  })
}

export async function POST(request: Request) {
  const user = await getCurrentSupabaseUser()
  if (!user) return json({ success: false, code: 'DRAFT_ACCESS_DENIED', message: '请先登录' }, { status: 401 })

  const restriction = await getLearningTransferRestriction(user.id)
  if (restriction) return restriction

  const parsed = CreateDraftSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return draftError('DRAFT_CREATE_FAILED', 400)

  // Validate mapSpec in draft data at write boundary
  const mapValidation = validateDraftMapSpecs(parsed.data.draft)
  if (!mapValidation.ok) {
    return json({ success: false, code: 'INVALID_MAP_SCHEMA', message: mapValidation.message }, { status: 400 })
  }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase.rpc('create_writing_draft', {
    p_id: parsed.data.id,
    p_task_type: parsed.data.taskType,
    p_request_id: parsed.data.requestId,
    p_draft_data: parsed.data.draft
  })

  if (error) {
    const code = errorCode(error, 'DRAFT_CREATE_FAILED')
    return draftError(code)
  }

  const now = new Date().toISOString()
  const result = data && typeof data === 'object' ? data as Record<string, unknown> : {}
  return json({
    success: true,
    draft: {
      id: typeof result.id === 'string' ? result.id : parsed.data.id,
      taskType: parsed.data.taskType,
      draftData: parsed.data.draft,
      createdAt: typeof result.createdAt === 'string' ? result.createdAt : now,
      updatedAt: typeof result.updatedAt === 'string' ? result.updatedAt : now
    } satisfies DraftRecord
  }, { status: result.created === false ? 200 : 201 })
}

export async function PATCH(request: Request) {
  const user = await getCurrentSupabaseUser()
  if (!user) return json({ success: false, code: 'DRAFT_ACCESS_DENIED', message: '请先登录' }, { status: 401 })

  const body = await request.json().catch(() => null)
  const complete = CompleteDraftSchema.safeParse(body)
  const supabase = await createSupabaseServerClient()

  if (complete.success) {
    const { error } = await supabase.rpc('complete_writing_draft', {
      p_id: complete.data.id, p_record_id: complete.data.recordId
    })
    if (error) return draftError(errorCode(error, 'DRAFT_UPDATE_FAILED'))
    return json({ success: true })
  }

  const restriction = await getLearningTransferRestriction(user.id)
  if (restriction) return restriction

  const parsed = UpdateDraftSchema.safeParse(body)
  if (!parsed.success) return draftError('DRAFT_UPDATE_FAILED', 400)

  // Validate mapSpec in draft data at write boundary
  const mapValidation = validateDraftMapSpecs(parsed.data.draft)
  if (!mapValidation.ok) {
    return json({ success: false, code: 'INVALID_MAP_SCHEMA', message: mapValidation.message }, { status: 400 })
  }

  const { data, error } = await supabase.rpc('update_writing_draft', {
    p_id: parsed.data.id,
    p_task_type: parsed.data.taskType,
    p_draft_data: parsed.data.draft
  })

  if (error) return draftError(errorCode(error, 'DRAFT_UPDATE_FAILED'))
  const result = data && typeof data === 'object' ? data as Record<string, unknown> : {}
  return json({
    success: true,
    draft: {
      id: parsed.data.id,
      taskType: parsed.data.taskType,
      draftData: parsed.data.draft,
      createdAt: '',
      updatedAt: typeof result.updatedAt === 'string' ? result.updatedAt : new Date().toISOString()
    } satisfies DraftRecord
  })
}

export async function PUT(request: Request) {
  const user = await getCurrentSupabaseUser()
  if (!user) return draftError('DRAFT_ACCESS_DENIED', 401)

  const restriction = await getLearningTransferRestriction(user.id)
  if (restriction) return restriction

  const parsed = UpdateDraftSchema.extend({ allowCreate: z.boolean(), remoteUpdatedAt: z.string().datetime({ offset: true }).nullable() }).safeParse(await request.json().catch(() => null))
  if (!parsed.success || (parsed.data.draft.kind === 'full_test') !== (parsed.data.taskType === 'mock') || parsed.data.draft.completed) {
    return draftError('DRAFT_UPDATE_FAILED', 400)
  }
  const { id, taskType, draft, allowCreate, remoteUpdatedAt } = parsed.data
  const mapValidation = validateDraftMapSpecs(draft)
  if (!mapValidation.ok) return json({ success: false, message: '草稿中的地图数据无法保存，请保留作文并联系支持。' }, { status: 400 })

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase.rpc('sync_writing_draft', {
    p_id: id, p_task_type: taskType, p_draft_data: draft, p_allow_create: allowCreate, p_remote_updated_at: remoteUpdatedAt
  })
  if (error) return draftError(errorCode(error, 'DRAFT_UPDATE_FAILED'))
  return json({ success: true, draft: { id, taskType, draftData: draft, ...data } })
}

export async function DELETE(request: Request) {
  const user = await getCurrentSupabaseUser()
  if (!user) return json({ success: false, code: 'DRAFT_ACCESS_DENIED', message: '请先登录' }, { status: 401 })

  const id = new URL(request.url).searchParams.get('id')
  const body = id ? null : await request.json().catch(() => null)
  const parsed = z.array(z.string().min(1).max(180)).min(1).max(50).safeParse(id ? [id] : body?.ids)
  if (!parsed.success) return draftError('DRAFT_DELETE_FAILED', 400)

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase.rpc('delete_writing_drafts', {
    p_ids: [...new Set(parsed.data)]
  })

  if (error) return draftError(errorCode(error, 'DRAFT_DELETE_FAILED'))
  return json({
    success: true,
    quota: normalizeQuota(data)
  })
}
