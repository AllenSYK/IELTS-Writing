'use client'

import { useId, useRef, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { AnnotatedEssay } from '@/components/evaluation/AnnotatedEssay'
import { AnnotationDialog } from '@/components/evaluation/AnnotationDialog'
import { EvaluationLayout } from '@/components/evaluation/EvaluationLayout'
import { ScoreSummary } from '@/components/evaluation/ScoreSummary'
import { TabList } from '@/components/ui/TabList'
import { criterionKeysForTask } from '@/lib/ielts-scoring'
import { CriterionLabels, type WritingRecord } from '@/lib/writing-record-types'
import styles from '@/app/website.module.css'

const reportTabs = [
  { value: 'original', label: '原文与批注' },
  { value: 'corrected', label: '修改对照' }
] as const

export function WebsiteDemoReport({
  record,
  onNavigateDrill
}: {
  record: WritingRecord
  onNavigateDrill?: () => void
}) {
  const reportId = useId()
  const [reportView, setReportView] = useState<(typeof reportTabs)[number]['value']>('original')
  const [selected, setSelected] = useState<string | null>(null)
  const annotationAnchor = useRef<HTMLButtonElement>(null)
  const evaluation = record.evaluation
  const annotations = evaluation.annotations ?? []
  const primaryAnnotation = annotations[0]
  const criteria = criterionKeysForTask(record.taskType).flatMap((key, index) => {
    const criterion = evaluation.criteria?.[key]
    return criterion
      ? [{ key, shortLabel: ['TR', 'CC', 'LR', 'GRA'][index], label: CriterionLabels[key], ...criterion }]
      : []
  })

  return (
    <div className={styles.reportShell}>
      <EvaluationLayout
        scoreSummary={
          <ScoreSummary
            record={record}
            evaluation={evaluation}
            criteria={criteria}
            mockTask="task2"
            onMockTaskChange={() => {}}
          />
        }
        essayPanel={
          <div className={styles.reportEssayCard}>
            <div className={styles.reportEssayBar}>
              <TabList
                id={reportId}
                label="作文查看方式"
                value={reportView}
                options={reportTabs}
                onChange={setReportView}
                className={styles.reportSubTabs}
              />
              <span className={styles.reportGuideHint}>
                {reportView === 'original'
                  ? '点击文中波浪线句段，展开锚定批注浮窗'
                  : '对照原文问题片段与修订后完整正文'}
              </span>
            </div>

            <div
              lang="en"
              id={`${reportId}-panel`}
              role="tabpanel"
              tabIndex={0}
              aria-labelledby={`${reportId}-tab-${reportView}`}
              className={styles.reportEssayBody}
            >
              {reportView === 'original' ? (
                <AnnotatedEssay
                  essay={record.essay}
                  annotations={annotations}
                  selectedId={selected}
                  onSelect={(annotationId, trigger) => {
                    annotationAnchor.current = trigger
                    setSelected(annotationId)
                  }}
                />
              ) : (
                <div className={styles.diffView}>
                  {primaryAnnotation && (
                    <div className={styles.diffCallout} lang="zh-CN">
                      <p className={styles.diffCalloutLabel}>
                        修订对照 · {primaryAnnotation.scoreCriterion}
                      </p>
                      <div className={styles.diffSnippet} lang="en">
                        <del className={styles.diffDel}>{primaryAnnotation.originalText}</del>
                        <ins className={styles.diffIns}>{primaryAnnotation.replacement}</ins>
                      </div>
                      <p className={styles.diffExplanation}>{primaryAnnotation.explanationZh}</p>
                    </div>
                  )}
                  <p className={styles.corrected}>{evaluation.correctedEssay}</p>
                </div>
              )}
            </div>

            {onNavigateDrill && (
              <div className={styles.reportContinuityBar}>
                <span className={styles.reportContinuityNote}>
                  薄弱项识别：<strong>GRA 6 · 句子结构</strong>，已生成对应专项巩固题
                </span>
                <button
                  type="button"
                  className={styles.workbenchLinkBtn}
                  onClick={onNavigateDrill}
                >
                  <span>进入专项训练</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </button>
              </div>
            )}

            <AnnotationDialog
              annotation={annotations.find((annotation) => annotation.id === selected) ?? null}
              anchorRef={annotationAnchor}
              overlapIds={[]}
              originalEssay={record.essay}
              annotations={annotations}
              onClose={() => setSelected(null)}
              onSelect={setSelected}
            />
          </div>
        }
      />
    </div>
  )
}
