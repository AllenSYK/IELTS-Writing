import type { AiFeature } from '@/lib/ai-gateway-settings'
import type { ManagedAiConfig } from '@/lib/ai-gateway'

export type QuotaModel = { feature?: AiFeature; gateway?: ManagedAiConfig }
export type QuotaPlanEntry = { feature: AiFeature; version: string; calls: number; input: number; output: number }

export function quotaPlanEntry(config: QuotaModel, stages: number, maxOutput: number, retries = true): QuotaPlanEntry | null {
  if (!config.feature || !config.gateway) return null
  const { versionId, settings } = config.gateway
  return {
    feature: config.feature,
    version: versionId,
    calls: stages * (retries ? settings.maxRetries + 1 : 1),
    input: settings.maxInputTokens,
    output: Math.min(settings.maxOutputTokens, maxOutput)
  }
}

export function promptQuotaPlan(config: QuotaModel) {
  // Two bank candidates, each with at most one structured-output retry.
  return quotaPlanEntry(config, 2 * Math.min(2, (config.gateway?.settings.maxRetries ?? 0) + 1), 4_000, false)
}

export function gradingQuotaPlan(config: QuotaModel, stages: number) {
  return quotaPlanEntry(config, stages, 4_800)
}
