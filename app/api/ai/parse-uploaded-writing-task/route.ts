import { getLearningTransferRestriction } from '@/lib/privacy-consents-server'
import { withAiOperation } from '@/lib/ai-gateway'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import {
  apiStatusForAiError,
  AiConfigurationError,
  AiProviderError,
  AiResponseError,
  getEffectiveVisionAiConfig
} from '@/lib/ai-provider'
import { recordAiUsage } from '@/lib/ai-usage'
import { json } from '@/lib/http'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { parseUploadedWritingTask } from '@/lib/uploaded-writing-task-ai'
import {
  validateImageUpload,
  type UploadedWritingTaskResult
} from '@/lib/uploaded-writing-task'
import { requireActiveWebLicense } from '@/lib/web-license/auth'

import { readRecognizedQuestion, recognizeTextQuestion, UploadedTextType } from '@/lib/question-bank/private-upload'

export const maxDuration = 300

const UploadBucket = 'writing-task-uploads'
const UploadRequestSchema = z.object({
  requestId: z.string().min(8).max(120).regex(/^[a-zA-Z0-9_-]+$/)
})

class UploadedTaskFlowError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number
  ) {
    super(message)
    this.name = 'UploadedTaskFlowError'
  }
}

function errorResponse(code: string, message: string, requestId: string, status: number) {
  return json({ error: { code, message, requestId } }, { status })
}

function safeFileName(name: string) {
  const normalized = name.normalize('NFKC').replace(/[^\p{L}\p{N}._ -]+/gu, '_').trim()
  return normalized.slice(0, 180) || 'uploaded-task'
}

function writingMode(result: Exclude<UploadedWritingTaskResult, { taskType: 'unknown' }>) {
  return result.taskType === 'task2' ? 'task2' as const : 'task1' as const
}

function successResponse(input: {
  uploadId: string
  result: Exclude<UploadedWritingTaskResult, { taskType: 'unknown' }>
  requestId: string
  cached: boolean
}) {
  return json({
    success: true,
    cached: input.cached,
    taskType: input.result.taskType,
    parseStatus: input.result.parseStatus,
    customTaskId: input.uploadId,
    preview: input.result,
    requestId: input.requestId
  })
}

async function cleanupExpiredUploads(service: ReturnType<typeof createSupabaseServiceRoleClient>, userId: string) {
  const { data } = await service
    .from('writing_task_uploads')
    .select('id, storage_path')
    .eq('user_id', userId)
    .lt('expires_at', new Date().toISOString())
    .limit(20)
  const paths = (data ?? []).flatMap((row) => row.storage_path ? [row.storage_path] : [])
  if (paths.length > 0) await service.storage.from(UploadBucket).remove(paths)
  if ((data ?? []).length > 0) {
    await service.from('writing_task_uploads').delete().in('id', (data ?? []).map((row) => row.id))
  }
}

function normalizedParseStatus(result: Exclude<UploadedWritingTaskResult, { taskType: 'unknown' }>) {
  if (result.taskType === 'task2') {
    return result.uncertainties.length > 0 ? 'partial' as const : result.parseStatus
  }
  const hasUnreadableValue = result.visuals.some((visual) => {
    if (visual.kind === 'line' || visual.kind === 'bar') {
      return visual.series.some((series) => series.values.some((value) => value === null))
    }
    if (visual.kind === 'pie') return visual.slices.some((slice) => slice.value === null)
    if (visual.kind === 'table') return visual.rows.some((row) => row.some((cell) => cell === null))
    return false
  })
  return result.uncertainties.length > 0 || hasUnreadableValue ? 'partial' as const : result.parseStatus
}

export async function POST(request: Request) {
  const check = await requireActiveWebLicense()
  const fallbackRequestId = `parse-${Date.now().toString(36)}`
  if (!check.ok) {
    return errorResponse(
      check.code === 'NOT_AUTHENTICATED' ? 'NOT_AUTHENTICATED' : 'LICENSE_REQUIRED',
      check.message,
      fallbackRequestId,
      check.status
    )
  }

  let uploadId: string | null = null
  let storagePath: string | null = null
  let requestId = fallbackRequestId
  let aiUsageModel: string | null = null
  let aiRequestAttempted = false
  let aiUsageRecorded = false
  const service = createSupabaseServiceRoleClient()

  try {
    const form = await request.formData()
    const parsedMeta = UploadRequestSchema.parse({ requestId: form.get('requestId') })
    requestId = parsedMeta.requestId
    const files = form.getAll('file')
    const file = files[0]
    const text = form.get('text')
    const textFile = file instanceof File && /\.txt$/i.test(file.name)
    const image = file instanceof File && !textFile ? file : null
    if (files.length > 1 || (!image && !textFile && typeof text !== 'string') || (file && typeof text === 'string')) {
      throw new UploadedTaskFlowError('INVALID_UPLOAD', '请选择一份题目文件，或输入题目文字。', 400)
    }
    if (image) {
      const restriction = await getLearningTransferRestriction(check.user.id)
      if (restriction) {
        const detail = await restriction.json() as { code: string; message: string }
        return errorResponse(detail.code, detail.message, requestId, restriction.status)
      }
    }
    await cleanupExpiredUploads(service, check.user.id)

    const { data: existingRequest, error: lookupError } = await service
      .from('writing_task_uploads')
      .select('id, status, parse_result, confirmed_question, storage_path')
      .eq('user_id', check.user.id)
      .eq('request_id', requestId)
      .maybeSingle()
    if (lookupError) throw lookupError
    const existingResult = readRecognizedQuestion(existingRequest?.parse_result)
    if (existingRequest?.id && ['parsed', 'confirmed'].includes(existingRequest.status) && existingResult) {
      return successResponse({
        uploadId: existingRequest.id,
        result: existingResult,
        requestId,
        cached: true
      })
    }
    if (existingRequest?.status === 'processing') {
      throw new UploadedTaskFlowError('TASK_IMAGE_PARSE_FAILED', '该图片正在识别，请稍候。', 409)
    }
    if (existingRequest?.id) {
      if (existingRequest.storage_path) {
        await service.storage.from(UploadBucket).remove([existingRequest.storage_path])
      }
      await service
        .from('writing_task_uploads')
        .delete()
        .eq('id', existingRequest.id)
        .eq('user_id', check.user.id)
    }

    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString()
    const { count, error: countError } = await service
      .from('writing_task_uploads')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', check.user.id)
      .gte('created_at', tenMinutesAgo)
    if (countError) throw countError
    if ((count ?? 0) >= 5) {
      throw new UploadedTaskFlowError('TASK_IMAGE_PARSE_FAILED', '上传过于频繁，请十分钟后再试。', 429)
    }

    if (!image) {
      let raw: FormDataEntryValue | null = text
      if (textFile && file instanceof File && file.size <= 64_000) {
        try { raw = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()) } catch { raw = null }
      }
      if (typeof raw !== 'string') throw new UploadedTaskFlowError('INVALID_TEXT', '请选择不超过 64 KB 的 UTF-8 TXT 文件。', 400)
      let result
      try {
        result = recognizeTextQuestion(UploadedTextType.parse(form.get('taskType')), raw)
      } catch (error) {
        throw new UploadedTaskFlowError('INVALID_TEXT', error instanceof z.ZodError
          ? '请输入 20 至 16,000 字符的题目并选择题目类型。'
          : error instanceof Error ? error.message : '无法读取这份题目。', 422)
      }
      const id = crypto.randomUUID()
      const { error } = await service.from('writing_task_uploads').insert({
        id, user_id: check.user.id, request_id: requestId, status: 'parsed',
        task_type: writingMode(result), original_file_name: textFile && file instanceof File ? safeFileName(file.name) : null,
        mime_type: 'text/plain', file_extension: 'txt', file_size: Buffer.byteLength(raw), original_text: raw,
        content_hash: createHash('sha256').update(raw).digest('hex'), parse_result: result
      })
      if (error?.code === '23505') return errorResponse('DUPLICATE_REQUEST', '请求已提交，请重试以取回预览。', requestId, 409)
      if (error) throw error
      return successResponse({ uploadId: id, result, requestId, cached: false })
    }

    const bytes = new Uint8Array(await image.arrayBuffer())
    const inspected = validateImageUpload({
      name: image.name, reportedMimeType: image.type, size: image.size, bytes
    })
    const contentHash = createHash('sha256').update(bytes).digest('hex')
    const { data: cached } = await service.from('writing_task_uploads')
      .select('parse_result, model').eq('user_id', check.user.id).eq('content_hash', contentHash)
      .in('status', ['parsed', 'confirmed']).gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false }).limit(1).maybeSingle()
    const cachedResult = readRecognizedQuestion(cached?.parse_result)

    uploadId = crypto.randomUUID()
    storagePath = `${check.user.id}/${uploadId}.${inspected.extension}`
    const { error: uploadError } = await service.storage
      .from(UploadBucket)
      .upload(storagePath, bytes, {
        contentType: inspected.mimeType,
        upsert: false,
        cacheControl: 'private, max-age=300'
      })
    if (uploadError) throw uploadError

    const { error: rowError } = await service.from('writing_task_uploads').insert({
      id: uploadId,
      user_id: check.user.id,
      request_id: requestId,
      task_type: 'unknown',
      status: 'processing',
      original_file_name: safeFileName(image.name),
      mime_type: inspected.mimeType,
      file_extension: inspected.extension,
      file_size: image.size,
      pixel_width: inspected.width,
      pixel_height: inspected.height,
      content_hash: contentHash,
      storage_path: storagePath
    })
    if (rowError) throw rowError

    const recognized = cachedResult
      ? { result: cachedResult, model: cached?.model ?? null }
      : await recognizeImage(storagePath, check)

    async function recognizeImage(path: string, access: Extract<Awaited<ReturnType<typeof requireActiveWebLicense>>, { ok: true }>) {
      const { data: signed, error: signedError } = await service.storage
        .from(UploadBucket)
        .createSignedUrl(path, 5 * 60)
      if (signedError || !signed?.signedUrl || !signed.signedUrl.startsWith('http')) {
        throw new UploadedTaskFlowError(
          'SIGNED_IMAGE_UNAVAILABLE',
          '题目图片暂时无法提供给识别服务，请重试。',
          502
        )
      }

      const visionConfig = await getEffectiveVisionAiConfig()
      aiUsageModel = visionConfig.model
      aiRequestAttempted = true
      const parsed = await withAiOperation({ userId: access.user.id, request, eligible: true, eligibleUntil: access.activation.expires_at, operationId: requestId }, () => parseUploadedWritingTask({
        signedImageUrl: signed.signedUrl,
        requestId,
        primaryConfig: visionConfig
      }))
      aiUsageModel = parsed.model
      await recordAiUsage({
        check: access,
        action: 'recognize_image',
        inputCharacters: 0,
        result: parsed.result,
        model: parsed.model
      })
      aiUsageRecorded = true
      return parsed
    }

    if (recognized.result.taskType === 'unknown') {
      const unclear = recognized.result.reason !== 'not_ielts_writing_task'
      throw new UploadedTaskFlowError(
        unclear ? 'TASK_IMAGE_TOO_UNCLEAR' : 'TASK_NOT_RECOGNIZED',
        recognized.result.message,
        422
      )
    }

    const finalResult = recognized.result.taskType === 'task2'
      ? { ...recognized.result, parseStatus: normalizedParseStatus(recognized.result) }
      : {
          ...recognized.result,
          parseStatus: normalizedParseStatus(recognized.result),
          sourceImagePath: `/api/user/uploaded-writing-tasks/${uploadId}/image`
        }
    const { error: updateError } = await service.from('writing_task_uploads')
      .update({ status: 'parsed', task_type: writingMode(finalResult), parse_result: finalResult, model: recognized.model })
      .eq('id', uploadId).eq('user_id', check.user.id).eq('status', 'processing').select('id').single()
    if (updateError) throw new UploadedTaskFlowError('CUSTOM_TASK_CREATE_FAILED', '题目已识别，但预览保存失败，请重试。', 500)

    return successResponse({
      uploadId,
      result: finalResult,
      requestId,
      cached: false
    })
  } catch (error) {
    if (aiRequestAttempted && !aiUsageRecorded) {
      await recordAiUsage({
        check,
        action: 'recognize_image',
        inputCharacters: 0,
        result: null,
        error,
        model: aiUsageModel
      })
    }
    const errorCode = error instanceof UploadedTaskFlowError
      ? error.code
      : error instanceof AiProviderError
        ? error.code
        : 'TASK_IMAGE_PARSE_FAILED'
    if (uploadId) {
      await service
        .from('writing_task_uploads')
        .update({
          status: 'failed',
          error_code: errorCode,
          storage_path: null
        })
        .eq('id', uploadId)
        .eq('user_id', check.user.id)
    }
    if (storagePath) await service.storage.from(UploadBucket).remove([storagePath])

    if (error instanceof UploadedTaskFlowError) {
      return errorResponse(error.code, error.message, requestId, error.status)
    }
    if (error instanceof z.ZodError) {
      return errorResponse('TASK_IMAGE_PARSE_FAILED', '上传请求格式不正确。', requestId, 400)
    }
    if (error instanceof AiConfigurationError) {
      return errorResponse('VISION_MODEL_NOT_CONFIGURED', '图片识别服务尚未配置。', requestId, 503)
    }
    if (error instanceof AiResponseError) {
      return errorResponse('MODEL_RESPONSE_INVALID', '图片识别结果格式无效，请直接重试。', requestId, 502)
    }
    if (error instanceof AiProviderError) {
      if (error.code === 'vision_model_image_input_unsupported') {
        return errorResponse(
          'VISION_MODEL_IMAGE_INPUT_UNSUPPORTED',
          '当前配置的图片识别模型暂时无法处理图片。',
          requestId,
          422
        )
      }
      if (error.code === 'ai_quota_exhausted') {
        return errorResponse(
          'VISION_SERVICE_QUOTA_EXHAUSTED',
          '图片识别服务额度暂时不足，请稍后再试。',
          requestId,
          503
        )
      }
      return errorResponse(
        'TASK_IMAGE_PARSE_FAILED',
        '图片识别服务暂时不可用，请稍后直接重试。',
        requestId,
        apiStatusForAiError(error)
      )
    }
    const message = error instanceof Error ? error.message : ''
    if (/图片|PNG|JPG|WebP|MIME|10 MB|像素/.test(message)) {
      return errorResponse('TASK_IMAGE_TOO_UNCLEAR', message, requestId, 400)
    }
    console.error('[uploaded-task-parse-failed]', {
      requestId,
      uploadId,
      error: error instanceof Error ? error.name : 'unknown'
    })
    return errorResponse('TASK_IMAGE_PARSE_FAILED', '题目图片识别失败，请直接重试。', requestId, 500)
  }
}
