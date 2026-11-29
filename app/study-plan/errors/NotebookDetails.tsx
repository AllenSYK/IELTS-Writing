'use client'

import { useRef, useState } from 'react'
import useSWR from 'swr'
import { CenteredDialog } from '@/components/ui/CenteredDialog'
import { notebookErrorMessage, notebookFetcher, notebookJson, notebookRequest } from '@/lib/error-notebook-client'
import {
  ErrorCategoryLabels, ErrorPatternStatusLabels, isAnalysisExercise, usableCorrection,
  type ErrorExercise, type ErrorNotebookPattern, type ErrorOccurrence
} from '@/lib/error-notebook-types'
import { canPractice, errorPatternTitle, notebookDate } from './notebook-format'
import styles from './notebook.module.css'

export type NotebookDetailActions = {
  onStart: (pattern: ErrorNotebookPattern) => void
  onGenerated: (pattern: ErrorNotebookPattern, exercise: ErrorExercise, exerciseToken: string) => void
}

export function NotebookDetails({ pattern, recordId, userId, actions, onClose }: {
  pattern: ErrorNotebookPattern
  recordId: string | null
  userId: string
  actions: NotebookDetailActions
  onClose: () => void
}) {
  const [generating, setGenerating] = useState(false)
  const [failure, setFailure] = useState('')
  const active = useRef(false)
  const reviewable = canPractice(pattern)
  const endpoint = `/api/study-plan/errors/${pattern.id}`

  async function generate() {
    if (active.current) return
    active.current = true
    setGenerating(true)
    setFailure('')
    try {
      const { exercise, exerciseToken } = await notebookRequest<{ exercise: ErrorExercise; exerciseToken: string }>(
        endpoint + '/exercise',
        notebookJson('POST', { action: 'generate', writingRecordId: recordId ?? undefined })
      )
      actions.onGenerated(pattern, exercise, exerciseToken)
    } catch (error) {
      setFailure(notebookErrorMessage(error, '专项练习生成失败，请重试。'))
    } finally {
      active.current = false
      setGenerating(false)
    }
  }

  return (
    <CenteredDialog open title={errorPatternTitle(pattern)}
      closeDisabled={generating} onClose={onClose}
      footer={reviewable && (
        <div className={styles.dialogActions}>
          <button className="ui-secondary-button" type="button" disabled={generating} onClick={generate}>
            {generating ? '正在生成同类题…' : failure ? '重试生成同类题' : '生成同类专项练习'}
          </button>
          <button className="ui-primary-button" type="button" disabled={generating} onClick={() => actions.onStart(pattern)}>开始练习</button>
        </div>
      )}
    >
      <div className={styles.detailBody}>
        <div className={styles.inline}>
          {errorPatternTitle(pattern) !== ErrorCategoryLabels[pattern.category] && <span>{ErrorCategoryLabels[pattern.category]}</span>}
          <span>{ErrorPatternStatusLabels[pattern.status]}</span>
          <span>出现在 {pattern.occurrenceCount} 篇作文中</span>
          <span>掌握度 {Math.round(pattern.masteryLevel * 100)}%</span>
          <span>复习 {pattern.reviewCount} 次（独立 {pattern.independentReviewCount} 次）</span>
        </div>
        {!pattern.exercise && <p className="ui-body-md">这条错题仅提供解析。</p>}
        {failure && <p className={styles.failure} role="alert">{failure}</p>}
        <ExampleList endpoint={endpoint} userId={userId} label={recordId ? '本篇例句' : '例句与解析'}
          filter={recordId ? { writingRecordId: recordId } : undefined} />
        {recordId && (
          <ExampleList endpoint={endpoint} userId={userId} label="其他作文中的例句" filter={{ excludeWritingRecordId: recordId }} />
        )}
      </div>
    </CenteredDialog>
  )
}

type Occurrences = { description: string; occurrences: ErrorOccurrence[]; total: number; limit: number }

function ExampleList({ endpoint, userId, label, filter }: {
  endpoint: string
  userId: string
  label: string
  filter?: Record<string, string>
}) {
  const [page, setPage] = useState(1)
  const params = new URLSearchParams({ ...filter, limit: '5', page: String(page) })
  const { data, error, isLoading, mutate } = useSWR<Occurrences>([
    `${endpoint}/occurrences?${params}`, userId
  ], notebookFetcher, { shouldRetryOnError: false, revalidateOnFocus: false })

  return (
    <section>
      <h3 className="ui-title-md">{label}</h3>
      {error ? (
        <div className={styles.inline}>
          <p className={styles.failure} role="alert">例句加载失败。</p>
          <button className="ui-secondary-button" type="button" onClick={() => void mutate()}>重试加载例句</button>
        </div>
      ) : isLoading ? <p role="status">正在加载例句…</p> : data && (
        <>
          {data.description && data.occurrences.every((item) => !item.explanation) && <p className="ui-body-md">{data.description}</p>}
          {data.occurrences.length === 0 && !data.description && <p className="ui-body-md">暂无例句。</p>}
          <ul className={styles.examples}>
            {data.occurrences.map(({ id, sentenceExcerpt, correction, explanation, kind, writingRecordId, sourceTitle, sourceSubmittedAt }) => {
              const reference = usableCorrection(sentenceExcerpt, correction)
              const analysis = isAnalysisExercise(kind)
              return <li key={id} className={styles.example}>
                {sentenceExcerpt && <p className={styles.original} lang="en">{sentenceExcerpt}</p>}
                {kind === 'delete' ? <p className="ui-label">建议删除</p>
                  : reference && <p className={analysis ? styles.original : styles.reference}>
                    <span className="ui-label">{analysis ? '优化示例' : '参考改法'}</span> <span lang="en">{reference}</span>
                  </p>}
                {explanation && <p className="ui-body-md">{explanation}</p>}
                <a className={styles.textAction} href={`/result?id=${writingRecordId}`}>
                  {sourceTitle ? `来源 · ${sourceTitle}` : '查看原批改报告'}
                  {sourceSubmittedAt && ` · ${notebookDate(sourceSubmittedAt)}`}
                </a>
              </li>
            })}
          </ul>
          {data.total > data.limit && (
            <div className={styles.pagination}>
              <button className="ui-secondary-button" type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页例句</button>
              <button className="ui-secondary-button" type="button" disabled={page >= Math.ceil(data.total / data.limit)} onClick={() => setPage(page + 1)}>下一页例句</button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
