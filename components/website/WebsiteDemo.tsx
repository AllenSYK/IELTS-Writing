'use client'

import { useId, useRef, useState } from 'react'
import { AnnotatedEssay } from '@/components/evaluation/AnnotatedEssay'
import { AnnotationDialog } from '@/components/evaluation/AnnotationDialog'
import { EvaluationLayout } from '@/components/evaluation/EvaluationLayout'
import { ScoreSummary } from '@/components/evaluation/ScoreSummary'
import { TabList } from '@/components/ui/TabList'
import { WritingTextArea } from '@/components/writing/WritingTextArea'
import { criterionKeysForTask } from '@/lib/ielts-scoring'
import { CriterionLabels, type WritingRecord } from '@/lib/writing-record-types'
import styles from '@/app/website.module.css'

const tabs = [{ value: 'writing', label: '写作界面' }, { value: 'report', label: '批改报告' }] as const
const reportTabs = [{ value: 'original', label: '原文与批注' }, { value: 'corrected', label: '修改示例' }] as const

export function WebsiteDemo({ record }: { record: WritingRecord }) {
  const id = useId()
  const reportId = useId()
  const [view, setView] = useState<(typeof tabs)[number]['value']>('writing')
  const [reportView, setReportView] = useState<(typeof reportTabs)[number]['value']>('original')
  const [selected, setSelected] = useState<string | null>(null)
  const annotationAnchor = useRef<HTMLButtonElement>(null)
  const evaluation = record.evaluation
  const annotations = evaluation.annotations ?? []
  const criteria = criterionKeysForTask(record.taskType).flatMap((key, index) => {
    const criterion = evaluation.criteria?.[key]
    return criterion ? [{ key, shortLabel: ['TR', 'CC', 'LR', 'GRA'][index], label: CriterionLabels[key], ...criterion }] : []
  })

  return <div className={styles.demo}>
    <TabList id={id} value={view} label="产品演示" options={tabs} onChange={setView} />
    <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${view}`} tabIndex={0}>
      {view === 'writing' ? <div className={styles.writing}>
        <div className={styles.prompt}>
          <p className={styles.taskLabel}>IELTS Writing Task 2</p>
          <h3 lang="en">{record.title}</h3>
          <p lang="en">{record.prompt}</p>
          <p>建议用时 40 分钟 · 至少 250 词</p>
        </div>
        <div className={styles.document}>
          <WritingTextArea value={record.essay} readOnly lang="en" aria-label="示例作文（只读）" />
          <p>{record.wordCount} 词</p>
        </div>
      </div> : <EvaluationLayout
        scoreSummary={<ScoreSummary record={record} evaluation={evaluation} criteria={criteria}
          mockTask="task2" onMockTaskChange={() => {}} />}
        essayPanel={<div className={styles.document}>
          <TabList id={reportId} label="作文查看方式" value={reportView} options={reportTabs} onChange={setReportView} />
          <div lang="en" id={`${reportId}-panel`} role="tabpanel" tabIndex={0} aria-labelledby={`${reportId}-tab-${reportView}`}>
            {reportView === 'original' ? <AnnotatedEssay essay={record.essay} annotations={annotations} selectedId={selected}
              onSelect={(annotationId, trigger) => {
                annotationAnchor.current = trigger
                setSelected(annotationId)
              }} /> : <p className={styles.corrected}>{evaluation.correctedEssay}</p>}
          </div>
          <AnnotationDialog annotation={annotations.find((annotation) => annotation.id === selected) ?? null}
            anchorRef={annotationAnchor} overlapIds={[]} originalEssay={record.essay} annotations={annotations}
            onClose={() => setSelected(null)} onSelect={setSelected} />
        </div>} />}
    </div>
  </div>
}
