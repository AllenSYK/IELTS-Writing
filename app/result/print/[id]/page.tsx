import type { Metadata } from 'next'
import Link from 'next/link'
import Image from 'next/image'
import { Task1Visual } from '@/components/task1/Task1Visual'
import type { Task1ChartSpec, Task1MapSpec, Task1ProcessSpec } from '@/lib/task1-chart-schema'
import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { applyAcceptedAnnotationChanges, isResolvedAnnotation } from '@/lib/essay-annotations'
import { criterionKeysForTask } from '@/lib/ielts-scoring'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { requireActiveWebLicense } from '@/lib/web-license/auth'
import { WritingRecordSelect, writingRecordFromRow } from '@/lib/writing-record-persistence'
import { CriterionLabels, formatBand, formatDate, TaskTypeLabels } from '@/lib/writing-records'
import { PrintButton } from './PrintButton'
import styles from './print.module.css'

export const metadata: Metadata = { title: '打印写作报告', robots: { index: false, follow: false } }

export default async function PrintReportPage({ params }: { params: Promise<{ id: string }> }) {
  const id = z.string().uuid().safeParse((await params).id)
  if (!id.success) notFound()
  const check = await requireActiveWebLicense()
  if (!check.ok) {
    if (check.status === 401) redirect(`/login?next=${encodeURIComponent(`/result/print/${id.data}`)}`)
    return <main className={styles.page}><h1>打印写作报告</h1><p>PDF 导出需要有效会员权益。</p><Link href="/billing">查看会员权益</Link></main>
  }
  const db = await createSupabaseServerClient()
  const { data, error } = await db.from('writing_records').select(WritingRecordSelect)
    .eq('id', id.data).eq('user_id', check.user.id).maybeSingle()

  if (error) throw new Error('Unable to load printable writing report')
  const record = data ? writingRecordFromRow(data as never) : null
  if (!record) notFound()

  const components = [record.components?.task1, record.components?.task2].filter((task) => task !== undefined)
  const tasks = record.taskType === 'mock' && components.length
    ? components
    : [{ ...record, essay: record.originalEssay ?? record.essay }]

  return (
    <main className={styles.page} data-main-content tabIndex={-1}>
      <div className={styles.actions}>
        <Link href={`/result?id=${record.id}`}>返回报告</Link>
        <PrintButton />
      </div>
      <header>
        <h1>{record.title}</h1>
        <p>{TaskTypeLabels[record.taskType]} · {formatDate(record.submittedAt)}</p>
        <p className={styles.overall}>Overall <strong>{formatBand(record.evaluation.overallBand)}</strong></p>
        <p>空与梦 IELTS Writing · AI 模拟评分，仅供练习参考。</p>
      </header>
      {tasks.map((task) => {
        const evaluation = task.evaluation
        const annotations = (evaluation?.annotations ?? []).filter((annotation) => isResolvedAnnotation(annotation, task.essay))
        const changes = task.acceptedChanges ?? []
        const modified = changes.length ? applyAcceptedAnnotationChanges(task.essay, changes, annotations) : ''
        const steps = evaluation?.nextSteps?.length ? evaluation.nextSteps : evaluation?.suggestions
        return (
          <section key={task.taskType}>
            <h2>{TaskTypeLabels[task.taskType]} · {formatBand(evaluation?.overallBand)}</h2>
            <h3>题目</h3>
            <p className={styles.essay} lang="en">{task.prompt}</p>
            {task.taskType === 'task1' && (task.chartSpec || task.mapSpec || task.processSpec) ? (
              <Task1Visual chartType={task.questionType ?? 'line_chart'} title={task.title}
                chartSpec={task.chartSpec as Task1ChartSpec | undefined}
                mapSpec={task.mapSpec as Task1MapSpec | undefined}
                processSpec={task.processSpec as Task1ProcessSpec | undefined} />
            ) : task.taskType === 'task1' && task.imageUrl ? (
              <Image alt={task.title} src={task.imageUrl} width={720} height={400} unoptimized className={styles.image} />
            ) : null}
            <h3>原文</h3>
            <p className={styles.essay} lang="en">{task.essay}</p>
            {evaluation ? (
              <>
                <h3>总体评价</h3>
                <p>{evaluation.summary || evaluation.overallFeedback}</p>
                {evaluation.uncertainty && <p>{evaluation.uncertainty}</p>}
                <dl>
                  {criterionKeysForTask(task.taskType).map((key) => {
                    const criterion = evaluation.criteria?.[key] ?? evaluation[key]
                    if (!criterion) return null
                    return <div key={key}><dt>{CriterionLabels[key]} · {formatBand(criterion.score)}</dt>
                      <dd>{criterion.feedback}
                        {criterion.evidence?.length ? <ul>{criterion.evidence.map((quote, index) => <li key={index}><q lang="en">{quote}</q></li>)}</ul> : null}
                        {criterion.whyNotHigher && <p>{criterion.whyNotHigher}</p>}
                      </dd></div>
                  })}
                </dl>
                {steps?.length ? <><h3>改进建议</h3><ol>{steps.map((step, index) => <li key={index}>{step}</li>)}</ol></> : null}
                {annotations.length > 0 && <><h3>逐句批注</h3><ol>{annotations.map((item) => (
                  <li key={item.id}><q lang="en">{item.originalText}</q>{item.replacement ? <> → <span lang="en">{item.replacement}</span></> : null}
                    <p>{item.explanationZh} {item.suggestion}</p></li>
                ))}</ol></>}
                {modified && <><h3>应用批注后的修改稿</h3><p className={styles.essay} lang="en">{modified}</p></>}
                {evaluation.improvedEssay && <><h3>AI 改写稿</h3><p className={styles.essay} lang="en">{evaluation.improvedEssay}</p></>}
                {evaluation.modelEssay && <><h3>范文</h3><p className={styles.essay} lang="en">{evaluation.modelEssay}</p></>}
                {evaluation.modelExamples?.map((example) => <div key={example.targetBand}>
                  <h3>范文 · 目标 {example.targetBand.toFixed(1)}</h3><p className={styles.essay} lang="en">{example.text}</p>
                </div>)}
              </>
            ) : <p>此任务暂无独立批改报告。</p>}
          </section>
        )
      })}
    </main>
  )
}
