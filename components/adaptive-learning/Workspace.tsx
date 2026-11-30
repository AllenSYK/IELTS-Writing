'use client'

import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Check, Download, FileText, Printer, SlidersHorizontal } from 'lucide-react'
import useSWR from 'swr'
import { useShareCards } from '@/components/sharing/ShareActions'
import { trendCardFromAnalysis } from '@/lib/share-cards'
import { useAuth } from '@/components/auth/UserSessionProvider'
import { PageSkeleton } from '@/components/loading/PageSkeleton'
import { CenteredDialog } from '@/components/ui/CenteredDialog'
import { WorkspaceFrame, Toolbar } from '@/components/ui/WorkspaceControls'
import { Input, Select, Button, Calendar, Checkbox, Panel } from '@/components/ui/controls'
import { addDaysToDateKey, LEARNING_TIME_ZONE } from '@/lib/date-utils'
import { ApiError, fetchJson } from '@/lib/api/client'
import { subscribeToBrowserRecovery } from '@/lib/browser-recovery'
import { CriterionNames, weekStart, type PlanSettings } from '@/lib/adaptive-learning/scoring'
import type { adaptiveOverview, CalendarTask } from '@/lib/adaptive-learning/server'
import { QuestionTypeLabels } from '@/lib/ielts-questions'
import styles from './workspace.module.css'

type View = 'plan' | 'analysis'
type Overview = Awaited<ReturnType<typeof adaptiveOverview>>
type Data = Overview & { tasks?: CalendarTask[]; month?: string; refreshFailed?: boolean }
type Range = '7' | '14' | '30' | 'all'

const Endpoint = '/api/study-plan/adaptive'
const MonthLabel = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', timeZone: 'UTC' })
const DayLabel = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'full', timeZone: 'UTC' })
const Weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const Status: Record<string, string> = { pending: '待开始', in_progress: '进行中', completed: '已完成', skipped: '已跳过', rescheduled: '已重新安排' }
const TaskNames: Record<string, string> = { task1: 'Task 1', task2: 'Task 2', full_test: '完整模考', grammar_drill: '专项', vocabulary_drill: '专项', review: '复习' }
const Reason: Record<string, string> = { review: '到期复习', coverage: '整篇写作', gap: '目标分薄弱项', exploration: '补充练习覆盖', mock: '限时练习' }
const LabelByType: Record<string, string> = QuestionTypeLabels

const displayBand = (value: number | null | undefined) =>
  value == null || !Number.isFinite(value) || value <= 0 ? '—' : value.toFixed(1)

const deltaBand = (value: number | null) =>
  value === null ? '—' : `${value > 0 ? '+' : ''}${value.toFixed(1)}`

async function write<T>(path: string, body: object) {
  return fetchJson<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
}

export function AdaptiveWorkspace({ view, legacy }: { view: View; legacy: ReactNode }) {
  const params = useSearchParams()
  const { userId, status } = useAuth()
  if (params.get('legacy') === '1') return legacy
  if (status === 'unauthenticated') return <main className="ui-page" data-main-content tabIndex={-1}>
    <Link href={view === 'plan' ? '/login?next=%2Fstudy-plan' : '/login?next=%2Fanalytics'}>登录后查看学习数据</Link>
  </main>
  return userId ? <AdaptiveContent key={userId + ':' + view} userId={userId} view={view} legacy={legacy} /> : <PageSkeleton variant="chart" />
}

function AdaptiveContent({ userId, view, legacy }: { userId: string; view: View; legacy: ReactNode }) {
  // All learning natural-day queries uniformly use Beijing Time (Asia/Shanghai).
  const timezone = LEARNING_TIME_ZONE
  const [month, setMonth] = useState<string>()
  const [range, setRange] = useState<Range>('14')
  const [editing, setEditing] = useState(false)
  const settingsButton = useRef<HTMLButtonElement>(null)
  const query = new URLSearchParams({ view, timezone, range })
  if (month && view === 'plan') query.set('month', month)
  const { data, error, mutate } = useSWR<Data, ApiError>([Endpoint + '?' + query.toString(), userId],
    ([url]: [string, string]) => fetchJson(url, { timeoutMs: 25_000 }),
    { shouldRetryOnError: false, revalidateOnReconnect: true, keepPreviousData: true })

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') void mutate() }
    window.addEventListener('ielts-writing-analytics-invalidated', refresh)
    const unsubscribe = subscribeToBrowserRecovery(refresh)
    return () => {
      window.removeEventListener('ielts-writing-analytics-invalidated', refresh)
      unsubscribe()
    }
  }, [mutate])

  if (error?.code === 'ADAPTIVE_SCHEMA_PENDING') return legacy
  if (error && !data) return <WorkspaceFrame width="wide">
    <div className="ds-stack">
      <p role="alert">{error.message}</p>
      <div className="ds-actions">
        <Button onClick={() => void mutate()}>重试</Button>
        {view === 'plan' && error.status === 403 && <Link className="ds-button ds-button--secondary" href="/billing">查看会员权益</Link>}
      </div>
    </div>
  </WorkspaceFrame>
  if (!data) return <PageSkeleton variant="chart" />

  return <WorkspaceFrame width="wide" aria-label={view === 'plan' ? '学习规划' : '学习分析'}>
    <div className={styles.pageStack}>
      {error && <p role="status" className={styles.statusNotice}>{error.message} <Button variant="secondary" onClick={() => void mutate()}>重试</Button></p>}
      {view === 'plan' ? (
        <>
          <PlanSummary data={data} settingsButtonRef={settingsButton} onEditGoal={() => setEditing(true)} />
          {data.refreshFailed && <p role="status" className={styles.statusNotice}>已显示上一份有效规划。<Button variant="secondary" onClick={() => void mutate()}>重试更新</Button></p>}
          <PlanCalendar data={data} onMonth={setMonth} onRefresh={() => void mutate()} />
          {!!data.plan.phase.length && (
            <section className={styles.section}>
              <h2 className={styles.sectionTitle}>后续备考阶段</h2>
              <ul className={styles.phaseList}>
                {data.plan.phase.map((phase) => (
                  <li key={phase.from}>
                    <time dateTime={phase.from}>{phase.from}</time> 至 <time dateTime={phase.through}>{phase.through}</time>
                    {' · '}
                    {phase.kind === 'exam' ? '考前整篇模考与错题复盘' : '巩固薄弱项与题型覆盖'}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {editing && (
            <GoalDialog
              initial={data.settings}
              today={data.today}
              timezone={timezone}
              triggerRef={settingsButton}
              onClose={() => setEditing(false)}
              onSaved={() => { setEditing(false); setMonth(undefined); void mutate() }}
            />
          )}
        </>
      ) : (
        <LearningAnalysis data={data} selectedRange={range} onRange={setRange} />
      )}
    </div>
  </WorkspaceFrame>
}

function PlanSummary({
  data,
  settingsButtonRef,
  onEditGoal
}: {
  data: Data
  settingsButtonRef: React.RefObject<HTMLButtonElement | null>
  onEditGoal: () => void
}) {
  const remaining = data.progress.todayRemaining
  const note = data.plan.stage !== null && data.plan.status === 'stage'
    ? `当前阶段目标 ${displayBand(Math.floor(data.plan.stage * 2 + 1e-10) / 2)}`
    : data.plan.status === 'met'
      ? '近期 Writing 估分已达到目标'
      : data.plan.status === 'baseline'
        ? '完成正式写作批改后将自动评估当前阶段目标'
        : ''

  return (
    <Panel aria-label="目标和任务概况" className={styles.summaryPanel}>
      <dl className={styles.metricsThree}>
        <div className={styles.metricItem}>
          <dt>当前 Writing</dt>
          <dd>{displayBand(data.analytics.ability.overall?.display)}</dd>
        </div>
        <div className={styles.metricItem}>
          <dt className={styles.metricLabelRow}>
            <span>Writing 目标</span>
            <button
              ref={settingsButtonRef}
              type="button"
              className={styles.inlineGoalBtn}
              onClick={onEditGoal}
            >
              <SlidersHorizontal size={13} aria-hidden="true" />
              {data.configured ? '目标设置' : '设置目标'}
            </button>
          </dt>
          <dd>{data.configured ? displayBand(data.settings.target) : '—'}</dd>
        </div>
        <div className={styles.metricItem}>
          <dt>今日剩余</dt>
          <dd>{remaining}<small> 分钟</small></dd>
        </div>
      </dl>
      {data.configured && note ? <p className={styles.summaryNote}>{note}</p> : null}
    </Panel>
  )
}

function GoalDialog({ initial, today, timezone, triggerRef, onClose, onSaved }: {
  initial: PlanSettings; today: string; timezone: string; triggerRef: React.RefObject<HTMLButtonElement | null>; onClose: () => void; onSaved: () => void
}) {
  const [days, setDays] = useState(initial.days)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError('')
    if (!days.length) { setError('至少选择一个学习日。'); return }
    const values = new FormData(event.currentTarget)
    setBusy(true)
    try {
      await write(Endpoint, {
        target: Number(values.get('target')),
        minutes: Number(values.get('minutes')),
        examDate: values.get('examDate') || null,
        days: [...days].sort(),
        timezone
      })
      onSaved()
    } catch (error) { setError(error instanceof Error ? error.message : '保存失败，请重试。') }
    finally { setBusy(false) }
  }
  return <CenteredDialog open variant="form" title="目标设置" triggerRef={triggerRef} closeDisabled={busy} onClose={onClose}>
    <form className={styles.form} onSubmit={(event) => void submit(event)}>
      <label>Writing 目标分<Select name="target" defaultValue={initial.target} required>
        {Array.from({ length: 17 }, (_, index) => 1 + index / 2).map((band) => <option key={band} value={band}>{band.toFixed(1)}</option>)}
      </Select></label>
      <label>考试日期（可选）<Input type="date" name="examDate" min={today} defaultValue={initial.examDate ?? ''} /></label>
      <label>每天学习时间（分钟）<Input type="number" name="minutes" min={10} max={240} required defaultValue={initial.minutes} /></label>
      <fieldset className={styles.weekdayFieldset}><legend>每周学习日</legend><div className={styles.weekdays}>
        {Weekdays.map((label, index) => {
          const day = (index + 1) % 7
          return <Checkbox key={day} checked={days.includes(day)}
            onChange={(event) => setDays(event.target.checked ? [...days, day] : days.filter((value) => value !== day))}>{label}</Checkbox>
        })}
      </div></fieldset>
      <p className={styles.meta}>平台估分用于制定练习目标。学习自然日统一按北京时间（Asia/Shanghai）计算。</p>
      {error && <p role="alert">{error}</p>}
      <div className={styles.actions}><Button type="submit" busy={busy}>保存设置</Button></div>
    </form>
  </CenteredDialog>
}

function shiftMonth(month: string, offset: number) {
  const date = new Date(month + '-01')
  date.setUTCMonth(date.getUTCMonth() + offset)
  return date.toISOString().slice(0, 7)
}

function PlanCalendar({ data, onMonth, onRefresh }: { data: Data; onMonth: (month: string | undefined) => void; onRefresh: () => void }) {
  const [picked, setPicked] = useState<string>()
  const [showCompleted, setShowCompleted] = useState(false)
  const month = data.month ?? data.today.slice(0, 7)
  const first = month + '-01'
  const start = weekStart(first)
  const next = shiftMonth(month, 1) + '-01'
  const weeks: string[][] = []
  for (let date = start; date < next; date = addDaysToDateKey(date, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDaysToDateKey(date, i)))
  }
  const selected = picked?.startsWith(month) ? picked : data.today.startsWith(month) ? data.today : first
  const tasks = data.tasks ?? []
  const days = new Map<string, CalendarTask[]>()
  for (const task of tasks) {
    const items = days.get(task.date) ?? []
    items.push(task)
    days.set(task.date, items)
  }
  const list = days.get(selected) ?? []
  const completed = list.filter((task) => task.status === 'completed')
  const visible = showCompleted ? list : list.filter((task) => task.status !== 'completed')

  function go(month: string | undefined) {
    setPicked(undefined)
    onMonth(month)
  }

  return (
    <div className={styles.calendarLayout}>
      <Panel className={styles.calendarPanel}>
        <Calendar
          className={styles.calendar}
          label={MonthLabel.format(new Date(first))}
          onPrevious={() => go(shiftMonth(month, -1))}
          onNext={() => go(shiftMonth(month, 1))}
          actions={<Button className={styles.todayBtn} variant="secondary" onClick={() => go(undefined)}>今天</Button>}
        >
          <table>
            <caption className="sr-only">{MonthLabel.format(new Date(first))}学习日历</caption>
            <thead><tr>{Weekdays.map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
            <tbody>{weeks.map((week) => <tr key={week[0]}>{week.map((day) => {
              const items = days.get(day)?.filter((task) => task.status !== 'skipped' && task.status !== 'rescheduled') ?? []
              const allDone = items.length > 0 && items.every((task) => task.status === 'completed')
              const free = !data.settings.days.includes(new Date(day).getUTCDay())
              const state = allDone ? '任务全部完成' : items.length ? `${items.length} 项任务` : free ? '休息' : '暂无任务'
              return (
                <td key={day}>
                  <Button
                    variant="quiet"
                    className={styles.day}
                    data-outside={day.slice(0, 7) !== month || undefined}
                    aria-label={DayLabel.format(new Date(day)) + '，' + state}
                    aria-current={day === data.today ? 'date' : undefined}
                    aria-pressed={day === selected}
                    onClick={() => {
                      setShowCompleted(false)
                      setPicked(day)
                      if (!day.startsWith(month)) onMonth(day.slice(0, 7))
                    }}
                  >
                    <time dateTime={day}>{Number(day.slice(8))}</time>
                    {allDone ? <Check size={13} aria-hidden="true" /> : items.length
                      ? <span className={styles.dot} aria-hidden="true" /> : free ? <span className={styles.rest} aria-hidden="true">休</span> : null}
                  </Button>
                </td>
              )
            })}</tr>)}</tbody>
          </table>
          <p className={styles.calendarLegend}>圆点表示有任务 · 对勾表示全部完成 · 休表示休息日（北京时间）</p>
        </Calendar>
      </Panel>

      <Panel className={styles.dayPanel} aria-labelledby="adaptive-day-heading">
        <div className={styles.sectionHeader}>
          <h2 id="adaptive-day-heading" className={styles.dayHeading}>{DayLabel.format(new Date(selected))}</h2>
        </div>
        {!list.length ? (
          <p className={styles.meta}>
            {data.configured ? '这一天暂无学习任务。' : '设置目标和每周学习日后，系统会自动安排每日任务。'}
          </p>
        ) : (
          <>
            <ul className={styles.list}>{visible.map((task) => <TaskRow task={task} key={task.id} onRefresh={onRefresh} />)}</ul>
            {!!completed.length && (
              <Button variant="quiet" className={styles.toggleCompletedBtn} onClick={() => setShowCompleted(!showCompleted)} aria-expanded={showCompleted}>
                {showCompleted ? '收起已完成任务' : `查看已完成任务（${completed.length}）`}
              </Button>
            )}
          </>
        )}
        {tasks.some((task) => task.status === 'in_progress' && task.date !== selected) && (
          <details className={styles.otherTasks}>
            <summary>继续其他日期的进行中任务</summary>
            <ul className={styles.list}>
              {tasks.filter((task) => task.status === 'in_progress' && task.date !== selected)
                .map((task) => <TaskRow task={task} key={task.id} onRefresh={onRefresh} showDate />)}
            </ul>
          </details>
        )}
      </Panel>
    </div>
  )
}

function TaskRow({ task, onRefresh, showDate }: { task: CalendarTask; onRefresh: () => void; showDate?: boolean }) {
  const router = useRouter()
  const writingParams = new URLSearchParams({ studyPlanTaskId: task.id })
  if (task.version) {
    writingParams.set('draft', 'draft-plan-' + task.id)
    writingParams.set('newDraft', '1')
  }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const writing = ['task1', 'task2', 'full_test'].includes(task.task)
  const active = ['pending', 'in_progress'].includes(task.status)
  const action = task.status === 'pending' ? '开始' : '继续'

  async function update(type: 'drill' | 'skip') {
    setError('')
    setBusy(true)
    try {
      const result = await write<{ attemptId: string | null }>(Endpoint + '/tasks/' + task.id, { action: type })
      if (result.attemptId) router.push('/study-plan/errors/skills?attempt=' + result.attemptId)
    } catch (error) { setError(error instanceof Error ? error.message : '任务暂时无法更新。') }
    finally { setBusy(false); onRefresh() }
  }

  return (
    <li className={styles.taskRow}>
      <div className={styles.taskCopy}>
        <strong className={styles.taskTitle}>{task.title || TaskNames[task.task]}</strong>
        <p className={styles.meta}>
          {[
            showDate ? task.date : '',
            TaskNames[task.task],
            `${task.minutes} 分钟`,
            task.status !== 'pending' ? Status[task.status] : '',
            task.reason?.kind ? Reason[task.reason.kind] : ''
          ].filter(Boolean).join(' · ')}
        </p>
        {error ? <p role="alert" className={styles.errorInline}>{error}</p> : null}
      </div>
      <div className={styles.taskActions}>
        {active && writing && (task.version || task.status === 'in_progress') && (
          <Link className="ds-button ds-button--primary" href={`/write/${task.task === 'full_test' ? 'mock' : task.task}?${writingParams.toString()}`}>
            {action}
          </Link>
        )}
        {active && !writing && task.version && (
          task.attemptId
            ? <Link className="ds-button ds-button--primary" href={`/study-plan/errors/skills?attempt=${task.attemptId}`}>继续</Link>
            : <Button busy={busy} onClick={() => void update('drill')}>{action}</Button>
        )}
        {active && !task.version && (!writing || task.status === 'pending') && (
          <Link className="ds-button ds-button--primary" href={`/study-plan?legacy=1&task=${task.id}&month=${task.date.slice(0, 7)}`}>打开旧任务</Link>
        )}
        {active && task.version && <Button variant="quiet" disabled={busy} onClick={() => void update('skip')}>跳过</Button>}
        {task.status === 'completed' && task.recordId && <Link className="ds-button ds-button--secondary" href={`/result?id=${task.recordId}`}>查看报告</Link>}
        {task.status === 'completed' && task.attemptId && <Link className="ds-button ds-button--secondary" href={`/study-plan/errors/skills?attempt=${task.attemptId}`}>查看作答</Link>}
      </div>
    </li>
  )
}

function ScoreTrendSvg({
  task1Trend,
  task2Trend
}: {
  task1Trend: Array<{ label: string; raw: number; count: number }>
  task2Trend: Array<{ label: string; raw: number; count: number }>
}) {
  const dates = Array.from(new Set([...task1Trend.map((d) => d.label), ...task2Trend.map((d) => d.label)])).sort()
  if (dates.length === 0) {
    return <p className={styles.meta}>所选时间范围内暂无有效评分趋势，完成批改后将在此绘制曲线。</p>
  }

  const width = 640
  const height = 190
  const padL = 34
  const padR = 16
  const padT = 16
  const padB = 28
  const plotW = width - padL - padR
  const plotH = height - padT - padB

  const t1Map = new Map(task1Trend.map((d) => [d.label, d.raw]))
  const t2Map = new Map(task2Trend.map((d) => [d.label, d.raw]))

  const xFor = (idx: number) => dates.length === 1 ? padL + plotW / 2 : padL + (idx / (dates.length - 1)) * plotW
  const yFor = (band: number) => {
    const clamped = Math.max(3, Math.min(9, band))
    return padT + ((9 - clamped) / 6) * plotH
  }

  const buildPath = (map: Map<string, number>) => {
    const pts: Array<{ x: number; y: number; date: string; value: number }> = []
    dates.forEach((date, idx) => {
      const value = map.get(date)
      if (value !== undefined) pts.push({ x: xFor(idx), y: yFor(value), date, value })
    })
    const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
    return { pts, d }
  }

  const s1 = buildPath(t1Map)
  const s2 = buildPath(t2Map)
  const yTicks = [4, 5.5, 7, 8.5]

  return (
    <div className={styles.chartWrap}>
      <svg viewBox={`0 0 ${width} ${height}`} className={styles.trendSvg} role="img" aria-label="Task 1 与 Task 2 分数走势图">
        {yTicks.map((tick) => {
          const y = yFor(tick)
          return (
            <g key={tick}>
              <line x1={padL} x2={width - padR} y1={y} y2={y} className={styles.gridLine} />
              <text x={padL - 8} y={y + 4} textAnchor="end" className={styles.axisText}>{tick.toFixed(1)}</text>
            </g>
          )
        })}

        {s1.d ? <path d={s1.d} fill="none" className={styles.lineTask1} /> : null}
        {s2.d ? <path d={s2.d} fill="none" className={styles.lineTask2} /> : null}

        {s1.pts.map((pt) => (
          <circle key={`t1-${pt.date}`} cx={pt.x} cy={pt.y} r="3.6" className={styles.dotTask1}>
            <title>{`${pt.date} Task 1: ${pt.value.toFixed(1)}`}</title>
          </circle>
        ))}
        {s2.pts.map((pt) => (
          <circle key={`t2-${pt.date}`} cx={pt.x} cy={pt.y} r="3.6" className={styles.dotTask2}>
            <title>{`${pt.date} Task 2: ${pt.value.toFixed(1)}`}</title>
          </circle>
        ))}

        {dates.map((date, idx) => {
          const step = Math.max(1, Math.ceil(dates.length / 6))
          if (idx % step !== 0 && idx !== dates.length - 1) return null
          return (
            <text key={date} x={xFor(idx)} y={height - 6} textAnchor="middle" className={styles.axisText}>
              {date.slice(5)}
            </text>
          )
        })}
      </svg>
      <div className={styles.chartLegend}>
        <span><i className={styles.legendDot2} aria-hidden="true" /> Task 2 大作文</span>
        <span><i className={styles.legendDot1} aria-hidden="true" /> Task 1 小作文</span>
      </div>
    </div>
  )
}

function ExportMenu({ range }: { range: Range }) {
  const [open, setOpen] = useState(false)
  const [downloading, setDownloading] = useState<'pdf' | 'txt' | null>(null)
  const [exportError, setExportError] = useState('')
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  async function download(format: 'pdf' | 'txt') {
    if (downloading) return
    setDownloading(format)
    setExportError('')
    try {
      const response = await fetch(`/api/analytics/export?format=${format}&range=${encodeURIComponent(range)}`, {
        credentials: 'same-origin'
      })
      if (!response.ok) {
        const body = await response.json().catch(() => null)
        throw new Error(body?.message || '导出失败，请稍后重试。')
      }
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      const ext = format === 'pdf' ? 'pdf' : 'txt'
      anchor.href = url
      anchor.download = `ielts-learning-analytics-${range}.${ext}`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 4000)
      setOpen(false)
    } catch (err) {
      setExportError(err instanceof Error ? err.message : '报告导出失败，请稍后重试。')
    } finally {
      setDownloading(null)
    }
  }

  return (
    <div ref={menuRef} className={styles.exportWrap}>
      <Button
        variant="secondary"
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        busy={downloading !== null}
        onClick={() => setOpen((prev) => !prev)}
      >
        <Download size={15} aria-hidden="true" />
        {downloading ? '正在生成…' : '导出报告'}
      </Button>
      {open ? (
        <div className={styles.exportMenu} role="menu" aria-label="选择导出格式">
          <button type="button" role="menuitem" className={styles.exportItem} disabled={downloading !== null} onClick={() => void download('pdf')}>
            <Download size={15} aria-hidden="true" />
            <span>
              <strong>导出 PDF 完整报告</strong>
              <small>A4 排版，含分数趋势、四项细目与行动建议</small>
            </span>
          </button>
          <button type="button" role="menuitem" className={styles.exportItem} disabled={downloading !== null} onClick={() => void download('txt')}>
            <FileText size={15} aria-hidden="true" />
            <span>
              <strong>导出 TXT 结构化报告</strong>
              <small>UTF-8 纯文本，便于归档与复盘</small>
            </span>
          </button>
          <Link role="menuitem" className={styles.exportItem} href={`/analytics/print?range=${encodeURIComponent(range)}`} onClick={() => setOpen(false)}>
            <Printer size={15} aria-hidden="true" />
            <span>
              <strong>打开打印视图</strong>
              <small>使用浏览器打印或另存为 PDF</small>
            </span>
          </Link>
          {exportError ? <p role="alert" className={styles.exportError}>{exportError}</p> : null}
        </div>
      ) : null}
    </div>
  )
}

function LearningAnalysis({ data, selectedRange, onRange }: { data: Data; selectedRange: Range; onRange: (range: Range) => void }) {
  const { analytics, progress, range } = data
  const shareCards = useMemo(() => analytics.tasks.flatMap(({ trend }, index) => {
    const card = trendCardFromAnalysis(index === 0 ? 'Task 1' : 'Task 2',
      trend.map(({ label, raw }) => ({ date: label, band: raw })))
    return card ? [card] : []
  }), [analytics.tasks])
  useShareCards(shareCards)

  const totalEssays = (analytics.tasks[0]?.history?.count ?? 0) + (analytics.tasks[1]?.history?.count ?? 0)
  const visibleCompletions = progress.completions.filter(({ day }) => range === 'all' || day >= addDaysToDateKey(data.today, 1 - Number(range)))
  const rangeLabel = range === 'all' ? '全部记录' : `近 ${range} 天`

  return (
    <div className={styles.pageStack}>
      <div className={styles.analysisToolbar}>
        <p className={styles.introCopy}>按北京时间（Asia/Shanghai）汇总真实批改与练习进度。</p>
        <Toolbar label="学习分析操作栏">
          <Select aria-label="统计周期" value={selectedRange} onChange={(event) => onRange(event.target.value as Range)}>
            <option value="7">近 7 天</option>
            <option value="14">近 14 天</option>
            <option value="30">近 30 天</option>
            <option value="all">全部记录</option>
          </Select>
          <ExportMenu range={selectedRange} />
        </Toolbar>
      </div>

      {totalEssays === 0 ? (
        <Panel className={styles.emptyOverview}>
          <dl className={styles.metricsThree}>
            <div className={styles.metricItem}>
              <dt>当前 Writing</dt>
              <dd>—</dd>
            </div>
            <div className={styles.metricItem}>
              <dt>Writing 目标</dt>
              <dd>{data.configured ? displayBand(data.settings.target) : '—'}</dd>
            </div>
            <div className={styles.metricItem}>
              <dt>已完成有效批改</dt>
              <dd>0<small> 篇</small></dd>
            </div>
          </dl>
          <div className={styles.emptyCtaRow}>
            <p className={styles.meta}>完成至少 1 篇正式写作批改后，这里会自动呈现趋势图、四项维度表现与薄弱技能建议。完整明细也可通过右上角“导出报告”下载。</p>
            <Link className="ds-button ds-button--primary" href="/practice">去写作练习</Link>
          </div>
        </Panel>
      ) : (
        <>
          <Panel aria-label="Writing 核心指标" className={styles.summaryPanel}>
            <dl className={styles.metricsThree}>
              <div className={styles.metricItem}>
                <dt>当前 Writing</dt>
                <dd>{displayBand(analytics.ability.overall?.display ?? analytics.overallHistory)}</dd>
              </div>
              <div className={styles.metricItem}>
                <dt>Writing 目标</dt>
                <dd>{data.configured ? displayBand(data.settings.target) : '—'}</dd>
              </div>
              <div className={styles.metricItem}>
                <dt>近 14 天变化</dt>
                <dd>{deltaBand(analytics.overallDelta)}</dd>
              </div>
            </dl>
          </Panel>

          <Panel className={styles.sectionPanel} aria-labelledby="analysis-trend">
            <div className={styles.sectionHeader}>
              <h2 id="analysis-trend" className={styles.sectionTitle}>{rangeLabel}分数趋势</h2>
              <span className={styles.meta}>共 {totalEssays} 篇有效批改{analytics.mocks.length ? ` · ${analytics.mocks.length} 次模考` : ''}</span>
            </div>
            <ScoreTrendSvg
              task1Trend={analytics.tasks[0]?.trend ?? []}
              task2Trend={analytics.tasks[1]?.trend ?? []}
            />
          </Panel>

          <div className={styles.analysisGrid}>
            {analytics.tasks.map(({ history, selected }, i) => {
              const avg = selected?.average.raw ?? history?.average.raw ?? null
              const criteria = CriterionNames.slice(i * 4, i * 4 + 4)
              return (
                <Panel key={i} className={styles.taskSummaryCard}>
                  <div className={styles.sectionHeader}>
                    <h3 className={styles.taskCardTitle}>Task {i + 1} {i === 0 ? '小作文' : '大作文'}</h3>
                    <span className={styles.taskCardBand}>{displayBand(avg)}</span>
                  </div>
                  <p className={styles.meta}>
                    {rangeLabel} {selected?.count ?? 0} 篇 · 累计 {history?.count ?? 0} 篇 · 最高 {displayBand(history?.highest.raw)}
                  </p>
                  <dl className={styles.criteriaStrip}>
                    {criteria.map((label, cIdx) => {
                      const val = selected?.criteria[cIdx] ?? history?.criteria[cIdx] ?? analytics.ability.criteria[i * 4 + cIdx]
                      return (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{displayBand(val)}</dd>
                        </div>
                      )
                    })}
                  </dl>
                </Panel>
              )
            })}
          </div>

          <Panel className={styles.sectionPanel} aria-labelledby="analysis-skills">
            <div className={styles.sectionHeader}>
              <h2 id="analysis-skills" className={styles.sectionTitle}>下一步重点提升</h2>
              <Link className="ds-button ds-button--quiet" href="/study-plan/errors/skills">全部专项与错题复习</Link>
            </div>
            {data.focus.length ? (
              <SkillList items={data.focus.slice(0, 3)} />
            ) : (
              <p className={styles.meta}>完成更多写作批改或专项训练后，优先提升项会自动排序显示。</p>
            )}
          </Panel>

          <details className={styles.detailsSection}>
            <summary>查看题型分布、模考与完成记录明细</summary>
            <div className={styles.detailsBody}>
              <div className={styles.analysisGrid}>
                {analytics.tasks.map(({ types }, i) => (
                  <div key={i}>
                    <h3 className={styles.subHeading}>Task {i + 1} 题型表现</h3>
                    {types.length ? (
                      <ul className={styles.statList}>
                        {types.map(({ label, raw, count }) => (
                          <li key={label}>
                            <span>{LabelByType[label] ?? label}</span>
                            <span>{displayBand(raw)} · {count} 篇</span>
                          </li>
                        ))}
                      </ul>
                    ) : <p className={styles.meta}>此范围暂无题型数据。</p>}
                  </div>
                ))}
              </div>
              {!!analytics.mocks.length && (
                <div>
                  <h3 className={styles.subHeading}>完整模考记录（{analytics.mocks.length} 次）</h3>
                  <ul className={styles.statList}>
                    {analytics.mocks.map(({ id, date, raw }) => (
                      <li key={id}>
                        <Link href={`/result?id=${id}`}>{date} 模考报告</Link>
                        <span>{displayBand(raw)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div>
                <h3 className={styles.subHeading}>学习计划执行（本周 {progress.completed}/{progress.scheduled} 项）</h3>
                {visibleCompletions.length ? (
                  <ul className={styles.statList}>
                    {visibleCompletions.slice(0, 8).map(({ id, day, title, minutes }) => (
                      <li key={id}><span>{title} · {minutes} 分钟</span><time dateTime={day}>{day}</time></li>
                    ))}
                  </ul>
                ) : <p className={styles.meta}>{rangeLabel}暂无计划完成记录。</p>}
              </div>
            </div>
          </details>
        </>
      )}
    </div>
  )
}

function SkillList({ items }: { items: Overview['focus'] }) {
  const statuses: Record<string, string> = { weak: '待突破', consolidating: '巩固中', mastered: '已掌握' }
  return (
    <ul className={styles.list}>
      {items.map((skill) => (
        <li className={styles.taskRow} key={skill.id}>
          <div className={styles.taskCopy}>
            <strong className={styles.taskTitle}>{skill.label}</strong>
            <p className={styles.meta}>
              {skill.task === 'task1' ? 'Task 1' : 'Task 2'} · {skill.status ? statuses[skill.status] : '待评估'}
            </p>
          </div>
          <div className={styles.taskActions}>
            <Link className="ds-button ds-button--secondary" href={`/study-plan/errors/skills?skill=${skill.id}&task=${skill.task}#skill-${skill.id}`}>
              开始训练
            </Link>
          </div>
        </li>
      ))}
    </ul>
  )
}
