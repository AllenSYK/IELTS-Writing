'use client'

import { useId, useRef, useState } from 'react'
import { AnnotatedEssay } from '@/components/evaluation/AnnotatedEssay'
import { AnnotationDialog } from '@/components/evaluation/AnnotationDialog'
import { EvaluationLayout } from '@/components/evaluation/EvaluationLayout'
import { ScoreSummary } from '@/components/evaluation/ScoreSummary'
import { TabList } from '@/components/ui/TabList'
import { criterionKeysForTask } from '@/lib/ielts-scoring'
import { CriterionLabels, type WritingRecord } from '@/lib/writing-record-types'
import styles from '@/app/website.module.css'

const reportTabs = [{ value: 'original', label: '原文与批注' }, { value: 'corrected', label: '修改示例' }] as const

export function WebsiteDemoReport({ record }: { record: WritingRecord }) {
  const reportId = useId()
  const [reportView, setReportView] = useState<(typeof reportTabs)[number]['value']>('original')
  const [selected, setSelected] = useState<string | null>(null)
  const annotationAnchor = useRef<HTMLButtonElement>(null)
  const evaluation = record.evaluation
  const annotations = evaluation.annotations ?? []
  const criteria = criterionKeysForTask(record.taskType).flatMap((key, index) => {
    const criterion = evaluation.criteria?.[key]
    return criterion ? [{ key, shortLabel: ['TR', 'CC', 'LR', 'GRA'][index], label: CriterionLabels[key], ...criterion }] : []
  })

  return <EvaluationLayout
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
    </div>} />
}
