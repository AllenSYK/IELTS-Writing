'use client'

import { useId, useState } from 'react'
import { CenteredDialog } from '@/components/ui/CenteredDialog'
import { Panel, Button } from '@/components/ui/controls'
import { TabList } from '@/components/ui/TabList'
import { scoreValue, type CriterionKey, type EssayEvaluation, type WritingRecord } from '@/lib/writing-records'
import styles from './report.module.css'

type CriterionSummary = {
  key: CriterionKey
  shortLabel: string
  label: string
  score: string
  feedback?: string
  evidence?: string[]
  whyNotHigher?: string
}

export function ScoreSummary({
  record, evaluation, criteria, mockTask, onMockTaskChange
}: {
  record: WritingRecord
  evaluation?: EssayEvaluation
  criteria: CriterionSummary[]
  mockTask: 'task1' | 'task2'
  onMockTaskChange: (task: 'task1' | 'task2') => void
}) {
  const mockTabsId = useId()
  const [detail, setDetail] = useState<'overall' | CriterionKey | null>(null)
  const isMock = record.taskType === 'mock' && Boolean(record.components?.task1 || record.components?.task2)
  const rawOverall = scoreValue(record.evaluation.overallBand || record.evaluation.bandEstimate)
  const overall = rawOverall !== null && rawOverall > 0 && rawOverall <= 9 ? rawOverall.toFixed(1) : '—'
  const rawTaskBand = scoreValue(evaluation?.overallBand)
  const taskBandDisplay = rawTaskBand !== null && rawTaskBand > 0 && rawTaskBand <= 9 ? rawTaskBand.toFixed(1) : '—'
  const summary = evaluation?.summary || evaluation?.overallFeedback
  const criterion = criteria.find((item) => item.key === detail)
  const steps = evaluation?.nextSteps?.length ? evaluation.nextSteps : evaluation?.suggestions

  return (
    <>
      <Panel className={`score-summary-panel ${styles.summary}`} data-mock={isMock || undefined}>
        <div className={styles.overall}>
          <span>Overall</span>
          <strong className={isMock ? undefined : 'result-score-value'} data-writing-overall>{overall}</strong>
          {isMock && overall === '—' && <span className={styles.secondary}>两项任务完成后计算</span>}
        </div>
        {isMock && (
          <TabList id={mockTabsId} label="模考任务切换" className="mock-task-tabs" value={mockTask} onChange={onMockTaskChange}
            options={[{ value: 'task1', label: 'Task 1' }, { value: 'task2', label: 'Task 2' }]} />
        )}
        <div id={isMock ? `${mockTabsId}-panel` : undefined} role={isMock ? 'tabpanel' : undefined}
          aria-labelledby={isMock ? `${mockTabsId}-tab-${mockTask}` : undefined}>
        {isMock && <p className={styles.taskBand}>单项得分 <strong className="result-score-value">{taskBandDisplay}</strong></p>}
        {summary && (
          <div className={`score-summary-overview ${styles.overview}`}>
            <h3 className="result-comment-title">总体评价</h3>
            <p className="result-comment-text is-collapsed">{summary}</p>
            <Button variant="quiet" onClick={() => setDetail('overall')}>查看完整评价</Button>
          </div>
        )}
        {evaluation && (
          <div className="criteria-grid" aria-label="四项评分">
            {criteria.map((item) => (
              <Button variant="quiet" key={item.key} className="criterion-card"
                aria-label={`${item.label} · ${item.score} · 评分详情`} onClick={() => setDetail(item.key)}>
                <span className="criterion-card-label">{item.label}</span>
                <strong className="criterion-card-score">{item.score}</strong>
                <span className="criterion-card-abbr">{item.shortLabel}</span>
              </Button>
            ))}
          </div>
        )}
        </div>
        <p className={styles.scoreNotice}>AI 批改采用平台模拟分档，仅供练习参考。<a href="/terms">服务条款</a></p>
      </Panel>
      <CenteredDialog open={detail !== null} title={criterion?.label ?? '总体评价'}
        variant="detail" onClose={() => setDetail(null)}>
        {criterion ? (
          <div className="criteria-detail-body">
            <div className="criteria-detail-hero">
              <strong className="criteria-detail-score">{criterion.score}</strong>
              <span className="criteria-detail-abbr">{criterion.shortLabel}</span>
            </div>
            <h3>评分说明</h3>
            <p>{criterion.feedback || '本次未返回该项具体说明。'}</p>
            {Boolean(criterion.evidence?.length) && (
              <><h3>原文依据</h3><ul>{criterion.evidence?.map((quote, index) => <li key={index}><q lang="en">{quote}</q></li>)}</ul></>
            )}
            {criterion.whyNotHigher && <><h3>进一步提分的要求</h3><p>{criterion.whyNotHigher}</p></>}
          </div>
        ) : (
          <div className={styles.feedback}>
            <p>{summary}</p>
            {evaluation?.strengths?.length ? <><h3>做得好的地方</h3><ul>{evaluation.strengths.map((item, i) => <li key={i}>{item}</li>)}</ul></> : null}
            {evaluation?.weaknesses?.length ? <><h3>需要改进的地方</h3><ul>{evaluation.weaknesses.map((item, i) => <li key={i}>{item}</li>)}</ul></> : null}
            {steps?.length ? <><h3>下一步建议</h3><ol>{steps.map((item, i) => <li key={i}>{item}</li>)}</ol></> : null}
            {evaluation?.uncertainty && <p>{evaluation.uncertainty}</p>}
          </div>
        )}
      </CenteredDialog>
    </>
  )
}
