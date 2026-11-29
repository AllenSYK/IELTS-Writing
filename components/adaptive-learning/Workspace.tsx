'use client'

import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import useSWR from 'swr'
import { useShareCards } from '@/components/sharing/ShareActions'
import { trendCardFromAnalysis } from '@/lib/share-cards'
import { useAuth } from '@/components/auth/UserSessionProvider'
import { PageSkeleton } from '@/components/loading/PageSkeleton'
import { CenteredDialog } from '@/components/ui/CenteredDialog'
import { Button, IconButton } from '@/components/ui/controls'
import { addDaysToDateKey } from '@/lib/date-utils'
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
const detailBand = (value: number | null | undefined) => value == null ? '—' : value.toFixed(2)
const displayBand = (value: number | null | undefined) => value == null ? '—' : value.toFixed(1)
const deltaBand = (value: number | null) => value === null ? '样本不足' : (value > 0 ? '+' : '') + value.toFixed(2)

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
  const [timezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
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
  if (error && !data) return <main className="ui-page" data-main-content tabIndex={-1}>
    <h1>{view === 'plan' ? '学习规划' : '学习分析'}</h1>
    <p role="alert">{error.message}</p><Button onClick={() => void mutate()}>重试</Button>
    {view === 'plan' && error.status === 403 && <Link href="/billing">查看会员权益</Link>}
  </main>
  if (!data) return <PageSkeleton variant="chart" />
  const title = view === 'plan' ? '学习规划' : '学习分析'
  return <main className={`ui-page ${styles.page}`} data-main-content tabIndex={-1}>
    <header className={styles.header}>
      <h1>{title}</h1>
      <nav className={styles.actions} aria-label={title}>
        <Link className="ds-button" href={view === 'plan' ? '/analytics' : '/study-plan'}>{view === 'plan' ? '学习分析' : '学习规划'}</Link>
        {view === 'plan' && <Button ref={settingsButton} onClick={() => setEditing(true)}>{data.configured ? '目标设置' : '设置学习目标'}</Button>}
      </nav>
    </header>
    {error && <p role="status">{error.message} <Button variant="secondary" onClick={() => void mutate()}>重试</Button></p>}
    {view === 'plan' ? <>
      <PlanSummary data={data} />
      {data.refreshFailed && <p role="status">已显示上一份有效规划。<Button variant="secondary" onClick={() => void mutate()}>重试更新</Button></p>}
      <PlanCalendar data={data} onMonth={setMonth} onRefresh={() => void mutate()} />
      {!!data.plan.phase.length && <section className={styles.section}>
        <h2>后续阶段</h2>
        <ul>{data.plan.phase.map((phase) => <li key={phase.from}>
          <time dateTime={phase.from}>{phase.from}</time> 至 <time dateTime={phase.through}>{phase.through}</time> · {phase.kind === 'exam' ? '考前整篇与复习' : '巩固薄弱项与题型覆盖'}
        </li>)}</ul>
      </section>}
      {editing && <GoalDialog initial={data.settings} today={data.today} timezone={timezone} triggerRef={settingsButton}
        onClose={() => setEditing(false)} onSaved={() => { setEditing(false); setMonth(undefined); void mutate() }} />}
    </> : <LearningAnalysis data={data} selectedRange={range} onRange={setRange} />}
  </main>
}

function PlanSummary({ data }: { data: Data }) {
  const remaining = data.progress.todayRemaining
  const note = data.plan.stage !== null && data.plan.status === 'stage'
    ? `当前阶段目标 ${displayBand(Math.floor(data.plan.stage * 2 + 1e-10) / 2)}`
    : data.plan.status === 'met' ? '近期 Writing 估分已达到目标'
      : data.plan.status === 'baseline' ? '先积累有效评分和练习记录，再评估阶段目标' : ''
  return <section aria-label="目标和任务概况" className={styles.summary}>
    <dl className={styles.metrics}>
      <div><dt>当前 Writing 估分</dt><dd>{displayBand(data.analytics.ability.overall?.display)}</dd></div>
      <div><dt>Writing 目标</dt><dd>{data.configured ? displayBand(data.settings.target) : '—'}</dd></div>
      <div><dt>今日剩余</dt><dd>{remaining}<small> 分钟</small></dd></div>
      <div><dt>本周计划完成</dt><dd>{data.progress.completed}<small> / {data.progress.scheduled}</small></dd></div>
    </dl>
    {data.configured && note && <p>{note}</p>}
  </section>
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
      await write(Endpoint, { target: Number(values.get('target')), minutes: Number(values.get('minutes')),
        examDate: values.get('examDate') || null, days: [...days].sort(), timezone })
      onSaved()
    } catch (error) { setError(error instanceof Error ? error.message : '保存失败，请重试。') }
    finally { setBusy(false) }
  }
  return <CenteredDialog open title="目标设置" triggerRef={triggerRef} closeDisabled={busy} onClose={onClose}>
    <form className={styles.form} onSubmit={(event) => void submit(event)}>
      <label>Writing 目标分<select name="target" defaultValue={initial.target} required>
        {Array.from({ length: 17 }, (_, index) => 1 + index / 2).map((band) => <option key={band} value={band}>{band.toFixed(1)}</option>)}
      </select></label>
      <label>考试日期（可选）<input type="date" name="examDate" min={today} defaultValue={initial.examDate ?? ''} /></label>
      <label>每天学习时间（分钟）<input type="number" name="minutes" min={10} max={240} required defaultValue={initial.minutes} /></label>
      <fieldset><legend>每周学习日</legend><div className={styles.weekdays}>
        {Weekdays.map((label, index) => {
          const day = (index + 1) % 7
          return <label key={day}><input type="checkbox" checked={days.includes(day)}
            onChange={(event) => setDays(event.target.checked ? [...days, day] : days.filter((value) => value !== day))} />{label}</label>
        })}
      </div></fieldset>
      <p className={styles.meta}>平台估分用于制定练习目标。考试日期按 {timezone} 计算。</p>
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
  return <div className={styles.calendarLayout}>
    <section aria-label="月历" className={styles.calendar}>
      <div className={styles.sectionHeader}>
        <h2>{MonthLabel.format(new Date(first))}</h2>
        <div className={styles.actions}>
          <IconButton label="上个月" onClick={() => go(shiftMonth(month, -1))}><ChevronLeft size={18} /></IconButton>
          <Button variant="secondary" onClick={() => go(undefined)}>今天</Button>
          <IconButton label="下个月" onClick={() => go(shiftMonth(month, 1))}><ChevronRight size={18} /></IconButton>
        </div>
      </div>
      <table>
        <caption className="sr-only">{MonthLabel.format(new Date(first))}学习日历</caption>
        <thead><tr>{Weekdays.map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
        <tbody>{weeks.map((week) => <tr key={week[0]}>{week.map((day) => {
          const items = days.get(day)?.filter((task) => task.status !== 'skipped' && task.status !== 'rescheduled') ?? []
          const allDone = items.length > 0 && items.every((task) => task.status === 'completed')
          const free = !data.settings.days.includes(new Date(day).getUTCDay())
          const state = allDone ? '任务全部完成' : items.length ? `${items.length} 项任务` : free ? '休息' : '暂无任务'
          return <td key={day}><button type="button" className={styles.day} data-outside={day.slice(0, 7) !== month || undefined}
            aria-label={DayLabel.format(new Date(day)) + '，' + state} aria-current={day === data.today ? 'date' : undefined}
            aria-pressed={day === selected} onClick={() => {
              setShowCompleted(false)
              setPicked(day)
              if (!day.startsWith(month)) onMonth(day.slice(0, 7))
            }}>
            <time dateTime={day}>{Number(day.slice(8))}</time>
            {allDone ? <Check size={14} aria-hidden="true" /> : items.length
              ? <span className={styles.dot} aria-hidden="true" /> : free ? <span className={styles.rest} aria-hidden="true">休</span> : null}
          </button></td>
        })}</tr>)}</tbody>
      </table>
      <p className={styles.meta}>圆点表示有任务 · 对勾表示全部完成 · 休表示休息日</p>
    </section>
    <section className={styles.dayPanel} aria-labelledby="adaptive-day-heading">
      <div className={styles.sectionHeader}><h2 id="adaptive-day-heading">{DayLabel.format(new Date(selected))}</h2></div>
      {!list.length ? <p className={styles.meta}>{data.configured ? '这一天暂无学习任务。' : '设置目标和时间后，日历会安排学习任务。'}</p>
        : <>
          <ul className={styles.list}>{visible.map((task) => <TaskRow task={task} key={task.id} onRefresh={onRefresh} />)}</ul>
          {!!completed.length && <Button variant="secondary" onClick={() => setShowCompleted(!showCompleted)} aria-expanded={showCompleted}>
            {showCompleted ? '收起已完成任务' : `查看已完成任务（${completed.length}）`}
          </Button>}
        </>}
      {tasks.some((task) => task.status === 'in_progress' && task.date !== selected) && <details>
        <summary>继续其他日期的任务</summary>
        <ul className={styles.list}>{tasks.filter((task) => task.status === 'in_progress' && task.date !== selected)
          .map((task) => <TaskRow task={task} key={task.id} onRefresh={onRefresh} showDate />)}</ul>
      </details>}
    </section>
  </div>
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
  const writing = ['task1','task2','full_test'].includes(task.task)
  const active = ['pending','in_progress'].includes(task.status)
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
  return <li className={styles.task}>
    <div>
      <strong>{task.title || TaskNames[task.task]}</strong>
      <p className={styles.meta}>{[showDate ? task.date : '', TaskNames[task.task], `${task.minutes} 分钟`,
        task.status !== 'pending' ? Status[task.status] : '', task.reason?.kind ? Reason[task.reason.kind] : ''].filter(Boolean).join(' · ')}</p>
    </div>
    <div className={styles.actions}>
      {active && writing && (task.version || task.status === 'in_progress') && <Link className="ds-button" href={`/write/${task.task === 'full_test' ? 'mock' : task.task}?${writingParams.toString()}`}>{action}</Link>}
      {active && !writing && task.version && (task.attemptId
        ? <Link className="ds-button" href={`/study-plan/errors/skills?attempt=${task.attemptId}`}>继续</Link>
        : <Button busy={busy} onClick={() => void update('drill')}>{action}</Button>)}
      {active && !task.version && (!writing || task.status === 'pending') && <Link className="ds-button" href={`/study-plan?legacy=1&task=${task.id}&month=${task.date.slice(0, 7)}`}>打开旧任务</Link>}
      {active && task.version && <Button variant="secondary" disabled={busy} onClick={() => void update('skip')}>跳过</Button>}
      {task.status === 'completed' && task.recordId && <Link href={`/result?id=${task.recordId}`}>查看报告</Link>}
      {task.status === 'completed' && task.attemptId && <Link href={`/study-plan/errors/skills?attempt=${task.attemptId}`}>查看作答</Link>}
    </div>
    {error && <p role="alert" className={styles.meta}>{error}</p>}
  </li>
}

function LearningAnalysis({ data, selectedRange, onRange }: { data: Data; selectedRange: Range; onRange: (range: Range) => void }) {
  const { analytics, progress, range } = data
  const shareCards = useMemo(() => analytics.tasks.flatMap(({ trend }, index) => {
    const card = trendCardFromAnalysis(index === 0 ? 'Task 1' : 'Task 2',
      trend.map(({ label, raw }) => ({ date: label, band: raw })))
    return card ? [card] : []
  }), [analytics.tasks])
  useShareCards(shareCards)
  const visibleCompletions = progress.completions.filter(({ day }) => range === 'all' || day >= addDaysToDateKey(data.today, 1 - Number(range)))
  const [first, second] = analytics.ability.taskBands
  const rangeLabel = range === 'all' ? '全部记录' : `近 ${range} 天`
  return <>
    <section className={styles.summary} aria-label="Writing 成绩概况">
      <dl className={styles.metrics}>
        <div><dt>当前 Writing 估分</dt><dd>{displayBand(analytics.ability.overall?.display)}</dd></div>
        <div><dt>Writing 目标</dt><dd>{data.configured ? displayBand(data.settings.target) : '—'}</dd></div>
        <div><dt>Task 1 Overall</dt><dd>{displayBand(first?.display)}</dd></div>
        <div><dt>Task 2 Overall</dt><dd>{displayBand(second?.display)}</dd></div>
      </dl>
      {analytics.ability.overall === null && <p className={styles.meta}>两项任务都有有效作文评分后显示 Writing 综合估分。</p>}
    </section>
    <section className={styles.section} aria-labelledby="analysis-bands">
      <div className={styles.sectionHeader}>
        <h2 id="analysis-bands">写作分项</h2>
        <label className={styles.range}>统计范围 <select value={selectedRange} onChange={(event) => onRange(event.target.value as Range)}>
          <option value="7">近 7 天</option><option value="14">近 14 天</option><option value="30">近 30 天</option><option value="all">全部</option>
        </select></label>
      </div>
      {range !== selectedRange && <p role="status">正在更新统计范围…</p>}
      <div className={styles.analysisGrid}>
        {analytics.tasks.map(({ history, selected }, i) => <section key={i}>
          <h3>Task {i + 1} Overall</h3>
          <dl className={styles.statList}>
            <div><dt>近期估分（原始均分）</dt><dd>{detailBand(analytics.ability.taskBands[i]?.raw)}</dd></div>
            <div><dt>历史平均（{history?.count ?? 0} 篇）</dt><dd>{detailBand(history?.average.raw)}</dd></div>
            <div><dt>{rangeLabel}均分（{selected?.count ?? 0} 篇）</dt><dd>{detailBand(selected?.average.raw)}</dd></div>
            <div><dt>最近 5 篇均分（{Math.min(5, history?.count ?? 0)} 篇）</dt><dd>{detailBand(history?.recent5.raw)}</dd></div>
            <div><dt>最近 10 篇均分（{Math.min(10, history?.count ?? 0)} 篇）</dt><dd>{detailBand(history?.recent10.raw)}</dd></div>
            <div><dt>最新单篇</dt><dd>{detailBand(history?.latest.raw)}</dd></div>
            <div><dt>历史最高单篇</dt><dd>{detailBand(history?.highest.raw)}</dd></div>
          </dl>
          <table className={styles.dataTable}>
            <caption className="sr-only">Task {i + 1} 四项评分</caption>
            <thead><tr><th scope="col">评分项</th><th scope="col">近期估计</th><th scope="col">{rangeLabel}平均</th><th scope="col">历史平均</th></tr></thead>
            <tbody>{CriterionNames.slice(i * 4, i * 4 + 4).map((label, criterion) => <tr key={label}>
              <th scope="row">{label}</th><td>{detailBand(analytics.ability.criteria[i * 4 + criterion])}</td>
              <td>{detailBand(selected?.criteria[criterion])}</td><td>{detailBand(history?.criteria[criterion])}</td>
            </tr>)}</tbody>
          </table>
        </section>)}
      </div>
      <p>Writing 历史平均 {detailBand(analytics.overallHistory)}</p>
    </section>
    <section className={styles.section} aria-labelledby="analysis-change">
      <h2 id="analysis-change">近 14 天成绩变化</h2>
      <p className={styles.meta}>{analytics.periods.current.join(' 至 ')} 对比 {analytics.periods.previous.join(' 至 ')}。
        每项任务在两个区间各需至少 {analytics.minimum} 篇评分版本、模型和练习形式可比的作文。</p>
      <dl className={styles.metrics}>
        <div><dt>Writing</dt><dd>{deltaBand(analytics.overallDelta)}</dd></div>
        {analytics.deltas.map(({ counts, raw }, i) => <div key={i}><dt>Task {i + 1}（{counts[0]} / {counts[1]} 篇）</dt><dd>{deltaBand(raw)}</dd></div>)}
      </dl>
    </section>
    <section className={styles.section} aria-labelledby="analysis-trend">
      <h2 id="analysis-trend">{rangeLabel}写作趋势与题型</h2>
      <div className={styles.analysisGrid}>
        {analytics.tasks.map(({ trend, types }, i) => <section key={i}>
          <h3>Task {i + 1}</h3>
          {trend.length ? <>
            <div className={styles.trend} aria-hidden="true">{trend.slice(-30).map((entry) =>
              <div key={entry.label} title={entry.label + ' · ' + detailBand(entry.raw)} style={{ height: Math.max(2, entry.raw / 9 * 100) + '%' }} />)}</div>
            <details><summary>查看日均分及样本</summary>
              <ul className={styles.statList}>{trend.map(({ label, raw, count }) => <li key={label}><time dateTime={label}>{label}</time><span>{detailBand(raw)} · {count} 篇</span></li>)}</ul>
            </details>
          </> : <p className={styles.meta}>此范围暂无有效评分。</p>}
          {!!types.length && <ul className={styles.statList}>{types.map(({ label, raw, count }) =>
            <li key={label}><span>{LabelByType[label] ?? label}</span><span>{detailBand(raw)} · {count} 篇</span></li>)}</ul>}
        </section>)}
      </div>
      {!!analytics.mocks.length && <details>
        <summary>完整模考 Overall（{analytics.mocks.length} 次）</summary>
        <ul className={styles.statList}>{analytics.mocks.map(({ id, date, raw }) => <li key={id}>
          <Link href={`/result?id=${id}`}>{date} 模考报告</Link><span>{detailBand(raw)}</span>
        </li>)}</ul>
      </details>}
    </section>
    <section className={styles.section} aria-labelledby="analysis-skills">
      <h2 id="analysis-skills">优先训练的能力</h2>
      {data.focus.length ? <>
        <SkillList items={data.focus.slice(0, 3)} />
        {data.focus.length > 3 && <details><summary>展开能力详情</summary><SkillList items={data.focus.slice(3)} /></details>}
      </> : <p className={styles.meta}>完成写作或专项后，优先训练项会在这里显示。</p>}
      <Link href="/study-plan/errors/skills">查看专项与错题复习</Link>
    </section>
    <section className={styles.section} aria-labelledby="analysis-completions">
      <h2 id="analysis-completions">学习任务完成</h2>
      <p>本周完成 {progress.completed} / {progress.scheduled} 项 · {progress.weekStart} 至 {progress.weekEnd}</p>
      <p>{rangeLabel}实际完成 {visibleCompletions.length} 项</p>
      {!!visibleCompletions.length && <details><summary>查看完成记录</summary>
        <ul className={styles.statList}>{visibleCompletions.map(({ id, day, title, minutes }) =>
          <li key={id}><span>{title} · {minutes} 分钟</span><time dateTime={day}>{day}</time></li>)}
        </ul>
      </details>}
    </section>
  </>
}

function SkillList({ items }: { items: Overview['focus'] }) {
  const statuses: Record<string, string> = { weak: '未掌握', consolidating: '巩固中', mastered: '已掌握' }
  return <ul className={styles.list}>{items.map((skill) => <li className={styles.task} key={skill.id}>
    <div><strong>{skill.label}</strong><p className={styles.meta}>
      {skill.task === 'task1' ? 'Task 1' : 'Task 2'} · {skill.status ? statuses[skill.status] : '待测量'}</p></div>
    <Link href={`/study-plan/errors/skills?skill=${skill.id}&task=${skill.task}#skill-${skill.id}`}>练习</Link>
  </li>)}</ul>
}
