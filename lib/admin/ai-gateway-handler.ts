import type { SupabaseClient } from '@supabase/supabase-js'
import { AiEndpointError, checkAiEndpoint } from '@/lib/ai-endpoint'
import { withAiOperation } from '@/lib/ai-gateway'
import { AiConnectionDefinitionSchema, AiModelChangeSchema, type AiAdminSnapshot } from '@/lib/ai-gateway-settings'
import { decryptAiApiKey, encryptAiApiKey, AiModelSecretError } from '@/lib/ai-model-secrets'
import { apiStatusForAiError, AiProviderError, AiResponseError, createAiRequestId, executeAI } from '@/lib/ai-provider'
import { MODEL_TEST_IMAGE } from '@/lib/admin/ai-models-handler'
import { json } from '@/lib/http'

const databaseMessages: Record<string, string> = {
  AI_CONFIG_CONFLICT: '配置已有更新，请刷新后再试。',
  AI_MODEL_UNPUBLISHED: '该时间没有已发布的模型版本。',
  AI_MODEL_DUPLICATE: '该供应商、接口和模型已存在，请新增现有模型的版本。',
  AI_KEY_MISSING: '请为新模型或新接口输入 API 密钥。',
  AI_RECONCILIATION_CONFLICT: '调用已对账、仍在运行，或供应商请求编号与记录冲突。'
}

class AdminGatewayError extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

function checkDatabase(error: { code?: string; message?: string } | null) {
  if (!error) return
  const code = error.message ?? ''
  if (error.code === 'PGRST202' || error.code === '42883') {
    throw new AdminGatewayError('AI_SCHEMA_REQUIRED', '模型账本迁移尚未应用。旧模型配置仍可使用。', 409)
  }
  if (error.code === 'P0002' || error.code === 'PGRST116') throw new AdminGatewayError('AI_NOT_FOUND', '模型或调用记录已不存在。', 404)
  if (Object.hasOwn(databaseMessages, code)) throw new AdminGatewayError(code, databaseMessages[code], 409)
  if (error.code === '23502' || error.code === '23514') {
    throw new AdminGatewayError('AI_INVALID_INPUT', '当前数据缺少价格或其他必填项。', 400)
  }
  throw new AdminGatewayError('AI_STORAGE_ERROR', '无法读取或保存模型网关数据。', 503)
}

async function readVersion(service: SupabaseClient, id: string) {
  const result = await service.from('model_configs').select('id,definition,encrypted_api_key').eq('id', id).single()
  checkDatabase(result.error)
  if (!result.data) throw new AdminGatewayError('AI_NOT_FOUND', '模型版本已不存在。', 404)
  const config = AiConnectionDefinitionSchema.safeParse(result.data.definition)
  if (!config.success) throw new AdminGatewayError('AI_INVALID_CONFIG', '模型版本格式无效。', 400)
  return { id, settings: config.data, key: decryptAiApiKey(result.data.encrypted_api_key) }
}

type Dependencies = {
  authorize: (request: Request) => Promise<{ user: { id: string }; service: SupabaseClient }>
  errorResponse: (error: unknown, fallback: string) => Response
}

export function createAdminAiGatewayHandlers({ authorize, errorResponse }: Dependencies) {
  function fail(error: unknown, requestId: string) {
    if (error instanceof AdminGatewayError || error instanceof AiProviderError) {
      const status = error instanceof AdminGatewayError ? error.status : apiStatusForAiError(error)
      return json({ success: false, message: error.message, code: error.code, requestId }, { status })
    }
    if (error instanceof AiEndpointError || error instanceof AiModelSecretError) {
      return json({ success: false, message: error.message, code: error.name, requestId }, { status: 400 })
    }
    return errorResponse(error instanceof Response ? error : new Error('AI Gateway operation failed'), '模型网关暂时不可用。')
  }

  return {
    async GET(request: Request) {
      const requestId = createAiRequestId('gen')
      try {
        const { service } = await authorize(request)
        const { data, error } = await service.rpc('ai_admin_snapshot')
        checkDatabase(error)
        return json({ success: true, ...(data as AiAdminSnapshot), requestId })
      } catch (error) {
        return fail(error, requestId)
      }
    },
    async POST(request: Request) {
      const requestId = createAiRequestId('gen')
      try {
        const { user, service } = await authorize(request)
        const parsed = AiModelChangeSchema.safeParse(await request.json().catch(() => null))
        if (!parsed.success) {
          return json({ success: false, message: parsed.error.issues[0]?.message ?? '配置无效。', requestId }, { status: 400 })
        }
        const input = parsed.data
        const audit = { p_actor: user.id, p_request_id: requestId }
        if (input.action === 'test') {
          const { settings, key, id } = await readVersion(service, input.versionId)
          const startedAt = Date.now()
          const testFeature = 'model_connection_test'
          await withAiOperation({ userId: user.id, request, feature: testFeature, operations: true, operationId: requestId },
            () => executeAI({
              provider: settings.provider, model: settings.model, baseUrl: settings.endpoint, endpoint: settings.endpoint,
              apiKey: key, feature: testFeature, gateway: { versionId: id, settings: { ...settings, maxRetries: 0 } }
            }, [{
              role: 'user',
              content: input.vision ? [
                { type: 'text', text: 'Return the dominant color of this image as a JSON object with a color field.' },
                { type: 'image_url', image_url: { url: MODEL_TEST_IMAGE } }
              ] : 'Return only this JSON object: {"ok":true}'
            }], {
              maxTokens: 128, requestId, stream: input.streaming, timeoutMs: 25_000, responseFormat: { type: 'json_object' },
              validate(value) {
                const result = value as { color?: unknown; ok?: unknown } | null
                if (input.vision ? typeof result?.color === 'string' && result.color.trim().toLowerCase() === 'red' : result?.ok === true) return true
                throw new AiResponseError('模型返回内容未通过能力检查。', 'ai_capability_test_failed')
              }
            }))
          return json({ success: true, latencyMs: Date.now() - startedAt, requestId })
        }
        if (input.action === 'reconcile') {
          const { error } = await service.rpc('ai_reconcile_call', {
            ...audit, p_call: input.callId, p_provider_id: input.providerRequestId, p_evidence: input.evidence,
            p_input_tokens: input.inputTokens, p_output_tokens: input.outputTokens, p_additional: input.additionalCny,
            p_vendor_total: input.vendorBilledCny, p_input_price: input.inputPrice, p_output_price: input.outputPrice
          })
          checkDatabase(error)
          return json({ success: true, requestId })
        }

        let fields: Record<string, unknown>
        switch (input.action) {
          case 'draft': {
            const { inputPrice, outputPrice, ...connection } = input.model
            const endpoint = checkAiEndpoint(connection.endpoint).toString()
            if (input.apiKey && !process.env.AI_SETTINGS_ENCRYPTION_KEY?.trim()) {
              throw new AdminGatewayError('AI_MASTER_KEY_MISSING', '请先设置服务端模型配置加密密钥。', 409)
            }
            fields = {
              p_model: input.modelId, p_version: input.expectedVersionId,
              p_definition: { ...connection, endpoint }, p_encrypted_key: input.apiKey ? encryptAiApiKey(input.apiKey, true) : undefined,
              p_input_price: inputPrice, p_output_price: outputPrice
            }
            break
          }
          case 'publish':
          case 'rollback': {
            const version = await readVersion(service, input.versionId)
            checkAiEndpoint(version.settings.endpoint)
            fields = { p_version: input.versionId, p_effective: input.effectiveAt }
            break
          }
          case 'cancel_publication':
            fields = { p_version: input.versionId }
            break
          case 'cancel_binding':
            fields = { p_version: input.bindingId }
            break
          case 'bind':
            fields = {
              p_feature: input.feature, p_model: input.modelId,
              p_version: input.expectedBindingId, p_effective: input.effectiveAt
            }
            break
        }
        const { data, error } = await service.rpc('ai_change_model', { ...audit, p_action: input.action, ...fields })
        checkDatabase(error)
        return json({ success: true, id: data, requestId })
      } catch (error) {
        return fail(error, requestId)
      }
    }
  }
}
