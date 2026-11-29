'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { CenteredDialog } from '@/components/ui/CenteredDialog'
import { NotebookRequestError, notebookErrorMessage, notebookJson, notebookRequest } from '@/lib/error-notebook-client'
import {
  ErrorCategoryLabels, ErrorExerciseInstructions, ErrorExerciseLabels, getErrorExerciseKind, isAnalysisExercise, usableCorrection,
  type ErrorAssessment, type ErrorExercise, type ErrorNotebookPattern, type ErrorReviewProgress
} from '@/lib/error-notebook-types'
import { errorPatternTitle, notebookDate } from './notebook-format'
import styles from './notebook.module.css'

export type ReviewQuestion = {
  pattern: ErrorNotebookPattern
  generated?: { exercise: ErrorExercise; exerciseToken: string }
}

type SavedKind = ErrorAssessment['result'] | 'self' | 'knowledge'
type PendingSave = { assessmentToken: string } | { method: 'self'; result: 'correct' | 'incorrect' } | { method: 'knowledge' }
type Task = 'grading' | 'reading' | 'saving'
const ResultLabels = { correct: '判定正确', partial: '部分正确', incorrect: '还需改进' }

export function ErrorReviewSession({ questions, recordId, onSaved, onClose }: {
  questions: ReviewQuestion[]
  recordId: string | null
  onSaved: () => void
  onClose: () => void
}) {
  const [results, setResults] = useState<(SavedKind | 'skipped')[]>([])
  const index = results.length
  const current = questions[index]

  if (!current) {
    const count = (kind: SavedKind | 'skipped') => results.filter((result) => result === kind).length
    return (
      <CenteredDialog open title="本轮复习总结" onClose={onClose}
        footer={<button className="ui-primary-button" type="button" onClick={onClose}>完成</button>}>
        <div className={styles.detailBody}>
          <p>已保存 {results.length - count('skipped')} / {questions.length} 题{count('skipped') > 0 && `，跳过 ${count('skipped')} 题`}。</p>
          <ul className={styles.summary}>
            <li>系统判定 · 正确 {count('correct')}，部分正确 {count('partial')}，待改进 {count('incorrect')}</li>
            <li>自评 {count('self')} 题</li>
            <li>专项分析 {count('knowledge')} 题</li>
          </ul>
        </div>
      </CenteredDialog>
    )
  }

  return (
    <QuestionDialog key={index} question={current} recordId={recordId}
      position={index + 1} total={questions.length} onClose={onClose} onSaved={onSaved}
      onNext={(outcome) => setResults((previous) => [...previous, outcome])} />
  )
}

function QuestionDialog({ question, recordId, position, total, onSaved, onNext, onClose }: {
  question: ReviewQuestion
  recordId: string | null
  position: number
  total: number
  onSaved: () => void
  onNext: (outcome: SavedKind | 'skipped') => void
  onClose: () => void
}) {
  const { pattern, generated } = question
  const kind = generated?.exercise.kind ?? pattern.exercise?.kind ?? getErrorExerciseKind(pattern.category)
  const isKnowledge = isAnalysisExercise(kind)
  const id = useId()
  const title = errorPatternTitle(pattern)
  const category = ErrorCategoryLabels[pattern.category]
  const target = [title, pattern.subcategory !== title && pattern.subcategory !== category ? pattern.subcategory : null].filter(Boolean).join(' · ')
  const original = generated?.exercise.original ?? pattern.exercise?.original ?? ''
  const sourceId = generated ? null : pattern.exercise?.sourceRecordId
  const endpoint = `/api/study-plan/errors/${pattern.id}`
  const scope = { writingRecordId: recordId ?? undefined, exerciseToken: generated?.exerciseToken }

  const [answer, setAnswer] = useState('')
  const [exercise, setExercise] = useState<ErrorExercise | null>(null)
  const reference = kind === 'delete' ? null : usableCorrection(original, exercise?.reference)
  const [assessment, setAssessment] = useState<ErrorAssessment | null>(null)
  const [busy, setBusy] = useState<Task | null>(null)
  const [failure, setFailure] = useState('')
  const [pendingSave, setPendingSave] = useState<PendingSave | null>(null)
  const [progress, setProgress] = useState<ErrorReviewProgress | null>(null)
  const attempt = useRef<string | null>(null)
  const inFlight = useRef(false)
  const body = useRef<HTMLDivElement>(null)
  const answerField = useRef<HTMLTextAreaElement>(null)
  const referenceHeading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    const dialog = body.current?.closest('dialog')
    const viewport = window.visualViewport
    if (!dialog || !viewport) return
    function resize() {
      if (!dialog || !viewport || viewport.scale !== 1) return
      dialog.style.setProperty('--notebook-viewport-height', `${viewport.height}px`)
      dialog.style.setProperty('--notebook-viewport-center', `${viewport.offsetTop + viewport.height / 2}px`)
    }
    resize()
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', resize)
    return () => {
      viewport.removeEventListener('resize', resize)
      viewport.removeEventListener('scroll', resize)
    }
  }, [])

  useEffect(() => {
    if (exercise) referenceHeading.current?.focus({ preventScroll: true })
    else answerField.current?.focus({ preventScroll: true })
  }, [exercise])

  async function run(task: Task, action: () => Promise<void>) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(task)
    setFailure('')
    try {
      await action()
    } catch (error) {
      const fallback = task === 'saving' ? '保存失败，作答还在，请重试保存。' : '暂时无法继续，作答还在，请重试。'
      setFailure(notebookErrorMessage(error, fallback))
    } finally {
      setBusy(null)
      inFlight.current = false
    }
  }

  async function save(selection: PendingSave) {
    setPendingSave(selection)
    setBusy('saving')
    attempt.current ??= crypto.randomUUID()
    try {
      const saved = await notebookRequest<ErrorReviewProgress>(
        endpoint + '/review', notebookJson('POST', { ...scope, ...selection, attemptId: attempt.current })
      )
      setProgress(saved)
      onSaved()
    } catch (error) {
      if (error instanceof NotebookRequestError && error.code === 'ASSESSMENT_EXPIRED') {
        setPendingSave(null)
        setAssessment(null)
        setExercise(null)
      }
      setFailure(notebookErrorMessage(error, '保存失败，作答还在，请重试保存。'))
    }
  }

  function grade() {
    if (!answer.trim()) return
    void run('grading', async () => {
      attempt.current ??= crypto.randomUUID()
      const graded = await notebookRequest<{ exercise: ErrorExercise; assessment: ErrorAssessment }>(
        endpoint + '/exercise', notebookJson('POST', { ...scope, action: 'grade', answer, attemptId: attempt.current })
      )
      setExercise(graded.exercise)
      setAssessment(graded.assessment)
      await save({ assessmentToken: graded.assessment.token })
    })
  }

  function reveal() {
    void run('reading', async () => {
      if (generated) {
        setExercise(generated.exercise)
        return
      }
      const response = await notebookRequest<{ exercise: ErrorExercise }>(
        endpoint + '/exercise', notebookJson('POST', { ...scope, action: 'reference' })
      )
      setExercise(response.exercise)
    })
  }

  const savedKind = assessment?.result ?? (isKnowledge ? 'knowledge' : 'self')
  const status = busy === 'grading' ? '正在判定作答…'
    : busy === 'reading' ? '正在加载解析…'
    : busy === 'saving' ? '正在保存复习进度…'
    : progress ? `复习已保存，掌握度 ${Math.round(progress.masteryLevel * 100)}%` : ''
  const footer = progress ? (
    <button className="ui-primary-button" type="button" onClick={() => onNext(savedKind)}>{position < total ? '下一题' : '查看复习总结'}</button>
  ) : pendingSave ? (
    <button className="ui-primary-button" type="button" disabled={!!busy} onClick={() => void run('saving', () => save(pendingSave))}>
      {busy ? '保存中…' : '重试保存'}
    </button>
  ) : exercise ? (
    isKnowledge ? (
      <button className="ui-primary-button" type="button" disabled={!!busy} onClick={() => void run('saving', () => save({ method: 'knowledge' }))}>
        标记已回顾
      </button>
    ) : (
      <>
        <button className="ui-secondary-button" type="button" disabled={!!busy} onClick={() => void run('saving', () => save({ method: 'self', result: 'incorrect' }))}>还需练习</button>
        <button className="ui-primary-button" type="button" disabled={!!busy} onClick={() => void run('saving', () => save({ method: 'self', result: 'correct' }))}>我已理解</button>
      </>
    )
  ) : (
    <>
      <button className="ui-secondary-button" type="button" disabled={!!busy} onClick={() => onNext('skipped')}>跳过</button>
      {isKnowledge ? (
        <button className="ui-primary-button" type="button" disabled={!!busy} onClick={reveal}>查看专项解析</button>
      ) : (
        <button className="ui-primary-button" type="submit" form={id + '-form'} disabled={!answer.trim() || !!busy}>
          {busy === 'grading' ? '判定中…' : failure ? '重新判定作答' : '提交答案'}
        </button>
      )}
    </>
  )

  return (
    <CenteredDialog open title={generated ? '同类专项练习' : ErrorExerciseLabels[kind]}
      description={`第 ${position} / ${total} 题`} className={styles.reviewDialog}
      onClose={onClose} closeDisabled={!!busy} footer={<div className={styles.dialogActions}>{footer}</div>}>
      <div className={styles.detailBody} ref={body}>
        <div>
          <h3 className="ui-title-md">{target}</h3>
          <p className="ui-body-md" id={id + '-instruction'}>{ErrorExerciseInstructions[kind]}</p>
        </div>
        <p className={styles.example} lang="en">{original}</p>
        {!isKnowledge && !exercise && (
          <form id={id + '-form'} method="post" className={styles.answer} onSubmit={(event) => { event.preventDefault(); grade() }}>
            <label className="ui-label" htmlFor={id}>你的作答</label>
            <textarea id={id} name="answer" ref={answerField} autoFocus rows={3} maxLength={2500} required
              aria-describedby={id + '-instruction'} value={answer} onChange={(event) => setAnswer(event.target.value)}
              disabled={!!busy} />
            <button className={styles.textAction} type="button" disabled={!!busy} onClick={reveal}>查看参考答案并自评</button>
          </form>
        )}
        {exercise && (
          <>
            {answer && <div><span className="ui-label">你的作答</span><p className={styles.original} lang="en">{answer}</p></div>}
            <section className={styles.example}>
              <h3 className="ui-title-md" tabIndex={-1} ref={referenceHeading}>{kind === 'delete' ? '删除理由' : isKnowledge ? '专项解析' : '参考答案'}</h3>
              {reference && <p className={isKnowledge ? styles.original : styles.reference} lang="en">{reference}</p>}
              <p className="ui-body-md">{exercise.explanation}</p>
            </section>
            {assessment ? (
              <div>
                <strong>{assessment.method === 'ai' ? 'AI 判定' : '规则判定'} · {ResultLabels[assessment.result]}</strong>
                <p className="ui-body-md">{assessment.feedback}</p>
              </div>
            ) : !isKnowledge && (
              <p className="ui-body-md">自评会记录本次学习，掌握度由独立的系统判定更新。</p>
            )}
          </>
        )}
        {sourceId && <a className={styles.textAction} href={`/result?id=${sourceId}`}>查看原批改报告</a>}
        <div role="status" className={styles.feedback}>
          {status}
          {progress && (
            <p className="ui-body-md">
              {assessment?.result === 'correct' && !progress.progressUpdated && !progress.alreadySaved && '本次属于同一复习间隔内的练习。'}
              {progress.nextReviewAt && ` 下次复习 ${notebookDate(progress.nextReviewAt)}。`}
            </p>
          )}
        </div>
        {failure && <p className={styles.failure} role="alert">{failure}</p>}
      </div>
    </CenteredDialog>
  )
}
