import { after } from 'next/server'
import { z } from 'zod'
import { json } from '@/lib/http'
import { adminApiError, requireAdminService } from '@/lib/web-license/admin-api'
import { MaxImportBytes, parseQuestionImport, type ImportLine } from '@/lib/question-bank/import'
import { buildImportPreview } from '@/lib/question-bank/preview'
import { cacheIntakeFeatures } from '@/lib/skill-mastery/question-bank'

const Id = z.string().uuid()
const Change = z.discriminatedUnion('action', [
  z.object({ action: z.literal('apply'), batchId: Id, rows: z.array(z.number().int().positive()).min(1).max(100) }),
  z.object({ action: z.literal('rollback'), batchId: Id }),
  z.object({ action: z.literal('restore'), batchId: Id }),
  z.object({ action: z.literal('reject'), candidateId: Id, note: z.string().trim().min(3).max(1_000) }),
  z.object({ action: z.literal('review'), candidateId: Id, record: z.record(z.string(), z.unknown()), copyrightEvidence: z.string().trim().min(5).max(2_000) })
])

export async function GET(request: Request) {
  try {
    const { service } = await requireAdminService(request)
    const { searchParams } = new URL(request.url)
    const batchId = searchParams.get('batch')
    const candidateId = searchParams.get('attachment')
    if (candidateId) {
      if (!Id.safeParse(candidateId).success) return json({ message: '文件不存在。' }, { status: 404 })
      const { data: candidate } = await service.from('question_upload_candidates').select('upload_id, user_id')
        .eq('id', candidateId).maybeSingle()
      if (!candidate?.upload_id) return json({ message: '文件不存在。' }, { status: 404 })
      const { data: upload } = await service.from('writing_task_uploads').select('storage_path, original_text')
        .eq('id', candidate.upload_id).eq('user_id', candidate.user_id).gt('expires_at', new Date().toISOString()).maybeSingle()
      const headers = { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment',
        'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
      if (upload?.original_text) return new Response(upload.original_text, { headers })
      if (!upload?.storage_path) return json({ message: '文件不存在。' }, { status: 404 })
      const attachment = await service.storage.from('writing-task-uploads').download(upload.storage_path)
      if (!attachment.data) return json({ message: '文件不存在。' }, { status: 404 })
      return new Response(attachment.data, { headers })
    }
    if (batchId) {
      if (!Id.safeParse(batchId).success) return json({ message: '导入批次不存在。' }, { status: 404 })
      const [batch, lines] = await Promise.all([
        service.from('question_bank_batches').select('id, filename, adapter, state').eq('id', batchId).maybeSingle(),
        service.from('question_bank_lines').select('row_no, canonical, issues, duplicates, state, question_id, message')
          .eq('batch_id', batchId).order('row_no').limit(500)
      ])
      if (batch.error || lines.error) return json({ message: '暂时无法读取批次。' }, { status: 503 })
      if (!batch.data) return json({ message: '导入批次不存在。' }, { status: 404 })
      return json({ batch: batch.data, lines: lines.data ?? [] })
    }
    const page = z.coerce.number().int().min(1).max(10_000).catch(1).parse(searchParams.get('page'))
    const start = (page - 1) * 20
    const [batches, candidates] = await Promise.all([
      service.from('question_bank_batches').select('id, filename, state, created_at', { count: 'exact' })
        .order('created_at', { ascending: false }).order('id').range(start, start + 19),
      service.from('question_upload_candidates')
        .select('id, upload_id, file_name, source_url, recognized, confirmed_question, state, batch_id, duplicate_status, authorized_at', { count: 'exact' })
        .order('authorized_at', { ascending: false }).order('id').range(start, start + 19)
    ])
    if (batches.error || candidates.error) return json({ message: '暂时无法读取题库审核。' }, { status: 503 })
    return json({ batches: batches.data, candidates: candidates.data, total: Math.max(batches.count ?? 0, candidates.count ?? 0) })
  } catch (error) {
    return adminApiError(error, '暂时无法读取题库审核。')
  }
}

export async function POST(request: Request) {
  try {
    const { service, user } = await requireAdminService(request)
    let filename: string
    let adapter: string
    let lines: ImportLine[]
    let similarity: boolean
    let candidateId: string | null = null
    let copyright: string | null = null
    if (request.headers.get('content-type')?.startsWith('multipart/form-data')) {
      const form = await request.formData()
      const file = form.get('file')
      if (!(file instanceof File) || file.size > MaxImportBytes) return json({ message: '请选择不超过 2 MB 的题库文件。' }, { status: 400 })
      filename = file.name.slice(0, 200)
      adapter = (typeof form.get('adapter') === 'string' && form.get('adapter') || filename.split('.').at(-1) || '').toString().toLowerCase()
      similarity = form.has('similarity')
      try {
        lines = await parseQuestionImport(adapter, Buffer.from(await file.arrayBuffer()))
      } catch (error) {
        return json({ message: error instanceof Error ? error.message : '题库文件格式无效。' }, { status: 422 })
      }
    } else {
      const parsed = Change.safeParse(await request.json().catch(() => null))
      if (!parsed.success) return json({ message: '请检查批次、审核意见或提交行。' }, { status: 400 })
      const input = parsed.data
      if (input.action === 'apply' || input.action === 'rollback' || input.action === 'restore') {
        const rpc = input.action === 'apply' ? 'apply_question_bank_batch'
          : input.action === 'rollback' ? 'roll_back_question_bank_batch' : 'restore_question_bank_batch'
        const args = { p_actor: user.id, p_batch: input.batchId, ...(input.action === 'apply' ? { p_rows: input.rows } : {}) }
        const { data, error } = await service.rpc(rpc, args)
        if (error || !data) return json({ message: '批次状态已变化或操作失败，请刷新核对。' }, { status: 409 })
        if (input.action !== 'rollback') {
          after(async () => {
            try {
              await cacheIntakeFeatures(service, input.batchId, input.action === 'apply' ? input.rows : undefined)
            } catch {
              console.warn('[writing-features] intake backfill pending', input.batchId)
            }
          })
        }
        return json({ success: true, batchId: input.batchId, result: data })
      }
      if (input.action === 'reject') {
        const { data, error } = await service.from('question_upload_candidates')
          .update({ state: 'rejected', reviewed_by: user.id, reviewed_at: new Date().toISOString(), review_note: input.note })
          .eq('id', input.candidateId).eq('state', 'pending').select('id').maybeSingle()
        return error || !data ? json({ message: '候选状态已变化，请刷新核对。' }, { status: 409 }) : json({ success: true })
      }
      candidateId = input.candidateId
      copyright = input.copyrightEvidence
      filename = `投稿 ${candidateId}`
      adapter = 'upload'
      similarity = true
      try {
        lines = await parseQuestionImport('json', Buffer.from(JSON.stringify([{
          ...input.record, sourceType: 'user_submitted', rights: 'license', rightsEvidence: copyright
        }])))
      } catch {
        return json({ message: '投稿资料无法读取。' }, { status: 422 })
      }
      if (lines[0].issues.length) return json({ message: lines[0].issues.join('；') }, { status: 422 })
    }

    const preview = await buildImportPreview(service, lines, similarity)
    const { data: batchId, error } = await service.rpc('create_question_bank_preview', {
      p_actor: user.id, p_filename: filename, p_adapter: adapter, p_lines: preview,
      p_candidate: candidateId, p_copyright: copyright
    })
    if (error || !batchId) return json({ message: '预览保存失败或候选状态已变化。' }, { status: 409 })
    return json({ success: true, batchId }, { status: 201 })
  } catch (error) {
    return adminApiError(error, '暂时无法处理题库审核。')
  }
}
