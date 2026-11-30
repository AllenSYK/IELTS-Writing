import { formatBand } from '@/lib/writing-records'
import type { WritingRecord } from '@/lib/writing-record-types'

export type AssessmentRevealPhase =
  | 'idle'
  | 'confirming'
  | 'submitting'
  | 'processing'
  | 'ready'
  | 'revealing'
  | 'report'
  | 'failed'
  | 'cancel_requested'
  | 'canceled'

export type AssessmentRevealCriterion = {
  code: string
  label: string
  score: string
}

export type AssessmentRevealResult = {
  recordId: string
  taskMode: 'task1' | 'task2' | 'mock'
  title: string
  overallBand: string
  criteria: AssessmentRevealCriterion[]
  partialFailed?: boolean
  warningMessage?: string
}

export type AssessmentRevealState = {
  phase: AssessmentRevealPhase
  stageLabel: string
  result: AssessmentRevealResult | null
  errorMessage: string | null
  cancelNotice: string | null
}

export type AssessmentRevealEvent =
  | { type: 'OPEN_CONFIRM' }
  | { type: 'DISMISS_CONFIRM' }
  | { type: 'START_SUBMIT'; stageLabel?: string }
  | { type: 'ENTER_PROCESSING'; stageLabel?: string }
  | { type: 'UPDATE_STAGE'; stageLabel: string }
  | { type: 'RESULT_PERSISTED'; result: AssessmentRevealResult }
  | { type: 'BEGIN_REVEAL' }
  | { type: 'OPEN_REPORT' }
  | { type: 'REQUEST_CANCEL' }
  | { type: 'CONFIRM_CANCELED'; message?: string }
  | { type: 'FAIL'; message: string }
  | { type: 'RESET' }

export const INITIAL_ASSESSMENT_REVEAL_STATE: AssessmentRevealState = {
  phase: 'idle',
  stageLabel: '',
  result: null,
  errorMessage: null,
  cancelNotice: null
}

export function isAssessmentRevealBusy(phase: AssessmentRevealPhase): boolean {
  return (
    phase === 'submitting' ||
    phase === 'processing' ||
    phase === 'cancel_requested' ||
    phase === 'ready' ||
    phase === 'revealing'
  )
}

export function isAssessmentRevealOverlayOpen(phase: AssessmentRevealPhase): boolean {
  return phase !== 'idle' && phase !== 'confirming' && phase !== 'report'
}

export function extractRevealResultFromRecord(
  record: WritingRecord,
  options: { partialFailed?: boolean; warningMessage?: string } = {}
): AssessmentRevealResult | null {
  if (!record?.id) return null
  const rawBand = record.evaluation?.overallBand || record.evaluation?.bandEstimate
  const formattedBand = formatBand(rawBand)
  if (!formattedBand || formattedBand === '—') return null

  if (record.taskType === 'mock') {
    const t1Band = formatBand(record.components?.task1?.evaluation?.overallBand || record.components?.task1?.evaluation?.bandEstimate)
    const t2Band = formatBand(record.components?.task2?.evaluation?.overallBand || record.components?.task2?.evaluation?.bandEstimate)
    return {
      recordId: record.id,
      taskMode: 'mock',
      title: record.title || 'Full IELTS Writing Test',
      overallBand: formattedBand,
      criteria: [
        { code: 'Task 1', label: '小作文（权重 1/3）', score: t1Band },
        { code: 'Task 2', label: '大作文（权重 2/3）', score: t2Band }
      ],
      partialFailed: options.partialFailed,
      warningMessage: options.warningMessage
    }
  }

  const c = record.evaluation?.criteria ?? {}
  const firstKey = record.taskType === 'task1' ? 'taskAchievement' : 'taskResponse'
  const firstCode = record.taskType === 'task1' ? 'TA' : 'TR'
  const firstLabel = record.taskType === 'task1' ? '任务完成度' : '任务回应'

  const criteria: AssessmentRevealCriterion[] = [
    {
      code: firstCode,
      label: firstLabel,
      score: formatBand((c[firstKey] ?? record.evaluation?.[firstKey])?.score)
    },
    {
      code: 'CC',
      label: '连贯与衔接',
      score: formatBand((c.coherenceCohesion ?? record.evaluation?.coherenceCohesion)?.score)
    },
    {
      code: 'LR',
      label: '词汇丰富度',
      score: formatBand((c.lexicalResource ?? record.evaluation?.lexicalResource)?.score)
    },
    {
      code: 'GRA',
      label: '语法准确性',
      score: formatBand((c.grammaticalRangeAccuracy ?? record.evaluation?.grammaticalRangeAccuracy)?.score)
    }
  ]

  return {
    recordId: record.id,
    taskMode: record.taskType,
    title: record.title || (record.taskType === 'task1' ? 'Task 1 写作' : 'Task 2 写作'),
    overallBand: formattedBand,
    criteria
  }
}

export function transitionAssessmentReveal(
  state: AssessmentRevealState,
  event: AssessmentRevealEvent
): AssessmentRevealState {
  switch (event.type) {
    case 'OPEN_CONFIRM':
      if (state.phase !== 'idle' && state.phase !== 'failed' && state.phase !== 'canceled') return state
      return { ...state, phase: 'confirming', errorMessage: null, cancelNotice: null }

    case 'DISMISS_CONFIRM':
      if (state.phase !== 'confirming') return state
      return { ...INITIAL_ASSESSMENT_REVEAL_STATE }

    case 'START_SUBMIT':
      // Strict double-submit protection
      if (isAssessmentRevealBusy(state.phase)) return state
      return {
        phase: 'submitting',
        stageLabel: event.stageLabel ?? '正在整理并保存稿件',
        result: null,
        errorMessage: null,
        cancelNotice: null
      }

    case 'ENTER_PROCESSING':
      if (state.phase !== 'submitting' && state.phase !== 'processing') return state
      return {
        ...state,
        phase: 'processing',
        stageLabel: event.stageLabel ?? '正在按雅思四项标准批改'
      }

    case 'UPDATE_STAGE':
      if (state.phase !== 'submitting' && state.phase !== 'processing') return state
      return { ...state, stageLabel: event.stageLabel }

    case 'REQUEST_CANCEL':
      if (state.phase !== 'submitting' && state.phase !== 'processing') return state
      return {
        ...state,
        phase: 'cancel_requested',
        cancelNotice: '正在停止本次等待。若服务端已完成批改，结果仍会保留在你的历史记录中。'
      }

    case 'CONFIRM_CANCELED':
      if (state.phase !== 'submitting' && state.phase !== 'processing' && state.phase !== 'cancel_requested') {
        return state
      }
      return {
        phase: 'canceled',
        stageLabel: '',
        result: null,
        errorMessage: null,
        cancelNotice: event.message ?? '已停止等待本次批改，你的作文草稿完整保留。若服务端稍后完成记录，可在历史记录中查看。'
      }

    case 'RESULT_PERSISTED':
      // Never allow fake reveal without a real persisted recordId and band score.
      if (!event.result?.recordId || !event.result.overallBand || event.result.overallBand === '—') {
        return {
          phase: 'failed',
          stageLabel: '',
          result: null,
          errorMessage: '未收到有效评分结果，草稿已完整保留，请稍后重试。',
          cancelNotice: null
        }
      }
      if (
        state.phase !== 'submitting' &&
        state.phase !== 'processing' &&
        state.phase !== 'cancel_requested'
      ) {
        return state
      }
      return {
        phase: 'ready',
        stageLabel: '批改已完成',
        result: event.result,
        errorMessage: null,
        cancelNotice: null
      }

    case 'BEGIN_REVEAL':
      if (state.phase !== 'ready' || !state.result) return state
      return { ...state, phase: 'revealing' }

    case 'OPEN_REPORT':
      if ((state.phase !== 'ready' && state.phase !== 'revealing') || !state.result) return state
      return { ...state, phase: 'report' }

    case 'FAIL':
      if (state.phase === 'ready' || state.phase === 'revealing' || state.phase === 'report') return state
      return {
        phase: 'failed',
        stageLabel: '',
        result: null,
        errorMessage: event.message || '批改未能完成，作文草稿已保留，你可以直接重试。',
        cancelNotice: null
      }

    case 'RESET':
      return { ...INITIAL_ASSESSMENT_REVEAL_STATE }

    default:
      return state
  }
}

const REVEAL_STORAGE_KEY = 'ielts-v8-pending-reveal-v1'
const REVEAL_TTL_MS = 30 * 60 * 1000

export function savePendingRevealSession(result: AssessmentRevealResult): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(
      REVEAL_STORAGE_KEY,
      JSON.stringify({ savedAt: Date.now(), result })
    )
  } catch {
    // Storage quota or private mode must never block navigation.
  }
}

export function readPendingRevealSession(now = Date.now()): AssessmentRevealResult | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(REVEAL_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { savedAt?: number; result?: AssessmentRevealResult }
    if (!parsed?.savedAt || now - parsed.savedAt > REVEAL_TTL_MS || !parsed.result?.recordId) {
      window.sessionStorage.removeItem(REVEAL_STORAGE_KEY)
      return null
    }
    return parsed.result
  } catch {
    return null
  }
}

export function clearPendingRevealSession(): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.removeItem(REVEAL_STORAGE_KEY)
  } catch {
    // Ignore storage cleanup errors.
  }
}
