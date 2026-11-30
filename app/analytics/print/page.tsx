import { redirect } from 'next/navigation'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { getCurrentSupabaseUser } from '@/lib/web-license/auth'
import { buildAnalyticsReportPayload, type AnalyticsRange } from '@/lib/analytics-report/builder'
import { PrintReportToolbar } from './PrintReportToolbar'

export const dynamic = 'force-dynamic'

export default async function AnalyticsPrintPage({
  searchParams
}: {
  searchParams: Promise<{ range?: string }>
}) {
  const user = await getCurrentSupabaseUser()
  if (!user) redirect('/login?next=/analytics')

  const sp = await searchParams
  const rawRange = sp.range ?? '14'
  const range: AnalyticsRange = rawRange === '7' || rawRange === '14' || rawRange === '30' || rawRange === 'all' ? rawRange : '14'

  const db = createSupabaseServiceRoleClient()
  const learnerLabel = user.email ? user.email.replace(/(^[^@]{2})[^@]*/, '$1***') : '当前学习者'
  const report = await buildAnalyticsReportPayload(db, user.id, { range, learnerLabel })

  return (
    <main style={{ maxWidth: 820, margin: '0 auto', padding: '32px 24px 56px', background: '#faf9f5', color: '#141413', fontFamily: 'var(--font-ui)' }}>
      <PrintReportToolbar range={range} />
      <article style={{ background: '#ffffff', border: '1px solid #dedbd1', borderRadius: 12, padding: '32px 36px' }}>
        <header style={{ borderBottom: '2px solid #c6613f', paddingBottom: 16, marginBottom: 24 }}>
          <p style={{ margin: 0, fontSize: 12, letterSpacing: '0.06em', color: '#6a6862', textTransform: 'uppercase' }}>{report.brandTitle}</p>
          <h1 style={{ margin: '6px 0 8px', fontSize: 24, fontFamily: 'var(--font-editorial)', fontWeight: 500 }}>{report.reportTitle}</h1>
          <p style={{ margin: 0, fontSize: 13, color: '#52514e' }}>
            统计周期：{report.rangeLabel} · 生成时间：{report.generatedAtBeijing}
          </p>
        </header>

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12, marginBottom: 24 }}>
          {[
            { label: '当前 Writing', value: report.summary.overallBand !== null ? report.summary.overallBand.toFixed(1) : '—', note: `有效批改 ${report.summary.totalGradedEssays} 篇` },
            { label: '目标分数', value: report.summary.targetBand.toFixed(1), note: report.summary.gapToTarget !== null ? (report.summary.gapToTarget > 0 ? `距目标 ${report.summary.gapToTarget.toFixed(1)} 分` : '已达成目标') : '待基线评估' },
            { label: '近 14 天变化', value: report.summary.delta14d !== null ? `${report.summary.delta14d > 0 ? '+' : ''}${report.summary.delta14d.toFixed(1)}` : '—', note: report.summary.stageLabel },
            { label: '考试日期', value: report.summary.examDate ?? '未设置', note: report.summary.daysToExam !== null ? `剩余 ${report.summary.daysToExam} 天` : `模考 ${report.summary.mockCount} 次` }
          ].map((kpi) => (
            <div key={kpi.label} style={{ background: '#faf9f5', border: '1px solid #e7e4dc', borderRadius: 10, padding: '12px 14px' }}>
              <div style={{ fontSize: 12, color: '#6a6862' }}>{kpi.label}</div>
              <div style={{ fontSize: 22, fontFamily: 'var(--font-editorial)', fontWeight: 500, margin: '4px 0', fontVariantNumeric: 'tabular-nums' }}>{kpi.value}</div>
              <div style={{ fontSize: 11.5, color: '#52514e' }}>{kpi.note}</div>
            </div>
          ))}
        </section>

        {[report.task1, report.task2].map((task) => (
          <section key={task.taskLabel} style={{ marginBottom: 22 }}>
            <h2 style={{ fontSize: 16, fontFamily: 'var(--font-editorial)', fontWeight: 500, borderBottom: '1px solid #e7e4dc', paddingBottom: 6, margin: '0 0 10px' }}>
              {task.taskLabel} · 均分 {task.averageBand !== null ? task.averageBand.toFixed(1) : '—'}（累计 {task.essayCount} 篇）
            </h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10 }}>
              {task.criteria.map((c) => (
                <div key={c.code} style={{ border: '1px solid #e7e4dc', borderRadius: 8, padding: '8px 10px' }}>
                  <div style={{ fontSize: 12, color: '#6a6862' }}>{c.code}</div>
                  <div style={{ fontSize: 17, fontWeight: 500, fontVariantNumeric: 'tabular-nums', marginTop: 2 }}>{c.average !== null ? c.average.toFixed(1) : '—'}</div>
                </div>
              ))}
            </div>
          </section>
        ))}

        <section style={{ marginBottom: 22 }}>
          <h2 style={{ fontSize: 16, fontFamily: 'var(--font-editorial)', fontWeight: 500, borderBottom: '1px solid #e7e4dc', paddingBottom: 6, margin: '0 0 10px' }}>
            优先提升技能与高频错题
          </h2>
          {report.prioritySkills.length > 0 ? (
            <ul style={{ margin: '0 0 12px', paddingLeft: 18, lineHeight: 1.7, fontSize: 13.5 }}>
              {report.prioritySkills.map((s) => (
                <li key={s.id}>[{s.task === 'task1' ? 'Task 1' : 'Task 2'}] {s.label} — 掌握度 {s.masteryPercent}%（{s.statusLabel}）</li>
              ))}
            </ul>
          ) : (
            <p style={{ fontSize: 13.5, color: '#52514e', margin: '0 0 10px' }}>暂无薄弱技能排序，完成写作批改或专项训练后自动生成。</p>
          )}
          {report.errorPatterns.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7, fontSize: 13.5 }}>
              {report.errorPatterns.map((e, idx) => (
                <li key={`${e.title}-${idx}`}>[{e.categoryLabel}] {e.title} — 累计 {e.occurrences} 次（{e.statusLabel}）</li>
              ))}
            </ul>
          )}
        </section>

        <section style={{ marginBottom: 22 }}>
          <h2 style={{ fontSize: 16, fontFamily: 'var(--font-editorial)', fontWeight: 500, borderBottom: '1px solid #e7e4dc', paddingBottom: 6, margin: '0 0 10px' }}>
            下一阶段行动建议
          </h2>
          <ol style={{ margin: 0, paddingLeft: 18, lineHeight: 1.75, fontSize: 13.5 }}>
            {report.recommendations.map((rec, idx) => <li key={idx}>{rec}</li>)}
          </ol>
        </section>

        <footer style={{ borderTop: '1px solid #e7e4dc', paddingTop: 12, fontSize: 12, color: '#6a6862', lineHeight: 1.6 }}>
          <p style={{ margin: '0 0 4px' }}>{report.completenessNote}</p>
          <p style={{ margin: 0 }}>{report.disclaimer}</p>
        </footer>
      </article>
    </main>
  )
}
