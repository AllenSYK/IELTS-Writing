'use client'

import { useEffect } from 'react'
import {
  isAssessmentRevealOverlayOpen,
  type AssessmentRevealState
} from '@/lib/assessment-reveal-state'
import styles from './assessment-reveal.module.css'

type AssessmentRevealProps = {
  state: AssessmentRevealState
  elapsedSeconds: number
  onCancel: () => void
  onRetry: () => void
  onReturnToEditor: () => void
  onOpenReport: (recordId: string) => void
  onAdvanceReveal: () => void
}

export function AssessmentReveal({
  state,
  elapsedSeconds,
  onCancel,
  onRetry,
  onReturnToEditor,
  onOpenReport,
  onAdvanceReveal
}: AssessmentRevealProps) {
  const open = isAssessmentRevealOverlayOpen(state.phase)

  // Move from 'ready' (sealed result received) -> 'revealing' (open vessel) immediately on next frame.
  useEffect(() => {
    if (state.phase !== 'ready') return
    const timer = window.setTimeout(() => {
      onAdvanceReveal()
    }, 120)
    return () => window.clearTimeout(timer)
  }, [state.phase, onAdvanceReveal])

  // Auto-open full report comfortably after reveal completes (user can click immediately at any moment).
  useEffect(() => {
    if (state.phase !== 'revealing' || !state.result) return
    const recordId = state.result.recordId
    const prefersReduced = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const delayMs = prefersReduced ? 1800 : 2400
    const timer = window.setTimeout(() => {
      onOpenReport(recordId)
    }, delayMs)
    return () => window.clearTimeout(timer)
  }, [state.phase, state.result, onOpenReport])

  if (!open) return null

  const isWorking = state.phase === 'submitting' || state.phase === 'processing'
  const isCancelling = state.phase === 'cancel_requested'
  const isRevealing = state.phase === 'ready' || state.phase === 'revealing'
  const isFailed = state.phase === 'failed'
  const isCanceled = state.phase === 'canceled'

  const heading = isRevealing
    ? '成绩单已就绪'
    : isFailed
      ? '批改暂未完成'
      : isCanceled
        ? '已停止等待结果'
        : isCancelling
          ? '正在停止等待…'
          : state.stageLabel || '正在批改作文'

  const subcopy = isRevealing
    ? '评分与逐句批注已保存至你的账号，即将进入完整报告。'
    : isFailed
      ? '你的作文草稿完整保留，不会丢失。'
      : isCanceled
        ? state.cancelNotice || '已停止本次等待，你可以继续修改作文或重新提交。'
        : isCancelling
          ? state.cancelNotice || '若服务端已完成批改，记录仍会自动保留在历史记录中。'
          : '正在按雅思官方四项标准评阅你的文章并生成逐句建议。'

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="assessment-reveal-title"
      aria-live="polite"
      data-assessment-reveal="true"
      data-phase={state.phase}
    >
      <div className={styles.vessel} data-phase={state.phase}>
        <div className={styles.accentRule} aria-hidden="true" />

        <div className={styles.sealRow}>
          <span className={styles.brandMark}>空与梦 · IELTS Writing</span>
          {isWorking || isCancelling ? (
            <span className={styles.elapsed}>已用时 {elapsedSeconds} 秒</span>
          ) : null}
        </div>

        <div className={styles.crestWrap} data-opened={isRevealing ? 'true' : 'false'} aria-hidden="true">
          <svg width="26" height="26" viewBox="0 0 26 26" fill="none" className={styles.crestRing}>
            {isRevealing ? (
              <>
                <circle cx="13" cy="13" r="10.5" stroke="currentColor" strokeWidth="1.5" />
                <path d="M8.5 13.4L11.6 16.5L17.8 10.1" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
              </>
            ) : isFailed || isCanceled ? (
              <>
                <circle cx="13" cy="13" r="10.5" stroke="currentColor" strokeWidth="1.5" />
                <path d="M13 8.5V13.8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                <circle cx="13" cy="17.2" r="1.1" fill="currentColor" />
              </>
            ) : (
              <>
                <circle cx="13" cy="13" r="10.5" stroke="currentColor" strokeWidth="1.4" strokeDasharray="4 3" />
                <path d="M9.5 17L16.8 9.7M12.2 9.5H17V14.3" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" />
              </>
            )}
          </svg>
        </div>

        <div className={styles.centerCopy}>
          <h2 id="assessment-reveal-title" className={styles.title}>{heading}</h2>
          <p className={styles.subtitle}>{subcopy}</p>
        </div>

        {isWorking || isCancelling ? (
          <div className={styles.progressHairline} aria-hidden="true">
            <div className={styles.progressSweep} />
          </div>
        ) : null}

        {isRevealing && state.result ? (
          <div className={styles.scoreReveal}>
            <div className={styles.overallBlock}>
              <div className={styles.overallMeta}>
                <span className={styles.overallKicker}>Overall Band</span>
                <span className={styles.overallTitle}>{state.result.title}</span>
              </div>
              <span className={styles.overallScore}>{state.result.overallBand}</span>
            </div>

            <div className={styles.criteriaGrid} data-count={state.result.criteria.length}>
              {state.result.criteria.map((item, idx) => (
                <div
                  key={item.code}
                  className={styles.criterionCard}
                  style={{ animationDelay: `${80 + idx * 45}ms` }}
                >
                  <span className={styles.criterionCode}>{item.code}</span>
                  <span className={styles.criterionScore}>{item.score}</span>
                  <span className={styles.criterionLabel}>{item.label}</span>
                </div>
              ))}
            </div>

            {state.result.partialFailed && state.result.warningMessage ? (
              <p className={styles.warningNote} role="status">{state.result.warningMessage}</p>
            ) : null}
          </div>
        ) : null}

        {isFailed && state.errorMessage ? (
          <p className={styles.errorNote} role="alert">{state.errorMessage}</p>
        ) : null}

        <div className={styles.actions}>
          {isWorking ? (
            <button type="button" className={styles.secondaryBtn} onClick={onCancel}>
              取消等待
            </button>
          ) : null}

          {isRevealing && state.result ? (
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => onOpenReport(state.result!.recordId)}
            >
              立即查看完整报告
            </button>
          ) : null}

          {isFailed ? (
            <>
              <button type="button" className={styles.secondaryBtn} onClick={onReturnToEditor}>
                返回修改作文
              </button>
              <button type="button" className={styles.primaryBtn} onClick={onRetry}>
                重新批改
              </button>
            </>
          ) : null}

          {isCanceled ? (
            <button type="button" className={styles.primaryBtn} onClick={onReturnToEditor}>
              返回写作编辑区
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
