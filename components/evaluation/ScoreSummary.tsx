'use client'

import { useState, useCallback, useLayoutEffect, useRef } from 'react'
import { ChevronDown } from 'lucide-react'
import { GlassPanel } from '@/components/app-ui'
import { CenteredDialog } from '@/components/ui/CenteredDialog'
import { ScoreLaurel } from '@/components/evaluation/ScoreLaurel'
import {
  formatBand,
  type CriterionKey,
  type EssayEvaluation,
  type WritingRecord,
  type WritingRecordComponent
} from '@/lib/writing-records'

type CriterionSummary = {
  key: CriterionKey
  shortLabel: string
  label: string
  score: string
  feedback?: string
  evidence?: string[]
  whyNotHigher?: string
}

function CriteriaDetailDialog({
  criterion,
  onClose
}: {
  criterion: CriterionSummary
  onClose: () => void
}) {
  return (
    <CenteredDialog
      open
      title={criterion.label}
      onClose={onClose}
      className="criteria-detail-dialog"
    >
      <div className="criteria-detail-body">
        <div className="criteria-detail-hero">
          <strong className="criteria-detail-score">{criterion.score}</strong>
          <span className="criteria-detail-abbr">{criterion.shortLabel}</span>
        </div>
        <div className="criteria-detail-feedback">
          <h3 className="ui-label">评分说明</h3>
          <p>{criterion.feedback || '本次未返回该项具体说明。'}</p>
        </div>
        {criterion.evidence && criterion.evidence.length > 0 && (
          <div className="criteria-detail-feedback">
            <h3 className="ui-label">具体表现</h3>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {criterion.evidence.map((e, i) => (
                <li key={i} style={{ marginBottom: 4 }}>{e}</li>
              ))}
            </ul>
          </div>
        )}
        {criterion.whyNotHigher && (
          <div className="criteria-detail-feedback">
            <h3 className="ui-label">为什么不是更高分</h3>
            <p>{criterion.whyNotHigher}</p>
          </div>
        )}
      </div>
    </CenteredDialog>
  )
}

function MockTaskTabs({
  activeTask,
  task1Component,
  task2Component,
  onChange
}: {
  activeTask: 'task1' | 'task2'
  task1Component?: WritingRecordComponent
  task2Component?: WritingRecordComponent
  onChange: (task: 'task1' | 'task2') => void
}) {
  const t1Ready = Boolean(task1Component?.evaluation?.overallBand || task1Component?.evaluation?.bandEstimate)
  const t2Ready = Boolean(task2Component?.evaluation?.overallBand || task2Component?.evaluation?.bandEstimate)

  return (
    <div className="mock-task-tabs" role="tablist" aria-label="模考任务切换">
      <button
        className={`mock-task-tab ${activeTask === 'task1' ? 'is-active' : ''}`}
        type="button"
        role="tab"
        aria-selected={activeTask === 'task1'}
        onClick={() => onChange('task1')}
      >
        Task 1{t1Ready ? '' : ' · 待批改'}
      </button>
      <button
        className={`mock-task-tab ${activeTask === 'task2' ? 'is-active' : ''}`}
        type="button"
        role="tab"
        aria-selected={activeTask === 'task2'}
        onClick={() => onChange('task2')}
      >
        Task 2{t2Ready ? '' : ' · 待批改'}
      </button>
    </div>
  )
}

export function ScoreSummary({
  record,
  evaluation,
  criteria,
  mockTask,
  onMockTaskChange
}: {
  record: WritingRecord
  evaluation?: EssayEvaluation
  mockTask: 'task1' | 'task2'
  onMockTaskChange: (task: 'task1' | 'task2') => void
  criteria: CriterionSummary[]
}) {
  const overall = formatBand(evaluation?.overallBand || evaluation?.bandEstimate)
  const [activeCriterion, setActiveCriterion] = useState<CriterionSummary | null>(null)
  const [isCommentExpanded, setIsCommentExpanded] = useState(false)
  const [isCommentOverflowing, setIsCommentOverflowing] = useState(false)
  const commentRef = useRef<HTMLParagraphElement>(null)
  const isMock = record.taskType === 'mock'
  const mockOverall = isMock && record.evaluation.overallBand ? formatBand(record.evaluation.overallBand) : null
  const displaySummary = evaluation
    ? evaluation.summary || evaluation.overallFeedback || '本次未返回总体评价。'
    : '此任务暂无独立批改报告。'

  const measureCommentOverflow = useCallback(() => {
    const comment = commentRef.current
    if (!comment) return

    const wasExpanded = comment.classList.contains('is-expanded')
    comment.classList.remove('is-expanded')
    comment.classList.add('is-collapsed')
    setIsCommentOverflowing(comment.scrollHeight > comment.clientHeight + 1)

    if (wasExpanded) {
      comment.classList.remove('is-collapsed')
      comment.classList.add('is-expanded')
    }
  }, [setIsCommentOverflowing])

  useLayoutEffect(() => {
    measureCommentOverflow()
    window.addEventListener('resize', measureCommentOverflow)
    return () => window.removeEventListener('resize', measureCommentOverflow)
  }, [displaySummary, measureCommentOverflow])

  const handleMockTaskChange = useCallback((task: 'task1' | 'task2') => {
    setIsCommentExpanded(false)
    setActiveCriterion(null)
    onMockTaskChange(task)
  }, [onMockTaskChange])

  function handleCardClick(criterion: CriterionSummary) {
    setActiveCriterion(criterion)
  }

  return (
    <>
      <GlassPanel className="score-summary-panel">
        {isMock && (
          <MockTaskTabs
            activeTask={mockTask}
            task1Component={record.components?.task1}
            task2Component={record.components?.task2}
            onChange={handleMockTaskChange}
          />
        )}

        <div className="score-summary-heading">
          <div className="score-summary-hero">
            <div className="score-summary-hero-inner">
              <div className="result-score-label">{isMock ? (mockTask === 'task1' ? 'Task 1 得分' : 'Task 2 得分') : '写作总分'}</div>
              <ScoreLaurel score={overall} />
              <div className="result-score-caption">{mockOverall ? `模考总分 ${mockOverall}` : '雅思写作模拟评分'}</div>
            </div>
          </div>

          <div className="score-summary-overview">
            <span className="result-comment-title">总体评价</span>
            <p
              ref={commentRef}
              id="result-overall-comment"
              className={`result-comment-text ${isCommentExpanded ? 'is-expanded' : 'is-collapsed'}`}
            >
              {displaySummary}
            </p>
            {isCommentOverflowing && (
              <button
                type="button"
                className="result-comment-toggle"
                aria-expanded={isCommentExpanded}
                aria-controls="result-overall-comment"
                onClick={() => setIsCommentExpanded((value) => !value)}
              >
                {isCommentExpanded ? '收起' : '展开全文'}
                <ChevronDown aria-hidden="true" size={15} strokeWidth={2} />
              </button>
            )}
          </div>
        </div>

        <div className="criteria-grid" aria-label="四项评分">
          {criteria.map((criterion) => (
            <button
              key={criterion.key}
              className="criterion-card"
              type="button"
              aria-label={`${criterion.label}：${criterion.score}分，点击查看详细评语`}
              onClick={() => handleCardClick(criterion)}
            >
              <span className="criterion-card-label">{criterion.label}</span>
              <strong className="criterion-card-score">{criterion.score}</strong>
              <span className="criterion-card-abbr">{criterion.shortLabel}</span>
              <span
                className="criteria-detail-btn"
                role="presentation"
                aria-hidden="true"
              >
                查看详情
              </span>
            </button>
          ))}
        </div>
      </GlassPanel>

      {activeCriterion && (
        <CriteriaDetailDialog
          criterion={activeCriterion}
          onClose={() => setActiveCriterion(null)}
        />
      )}
    </>
  )
}
