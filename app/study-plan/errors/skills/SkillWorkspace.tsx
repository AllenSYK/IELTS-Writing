'use client'

import Link from 'next/link'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { WorkspaceFrame, Toolbar } from '@/components/ui/WorkspaceControls'
import { useUserSession } from '@/components/auth/UserSessionProvider'
import { Task1Visual } from '@/components/task1/Task1Visual'
import { Input, Select, Textarea, Button, Panel, SegmentedControl } from '@/components/ui/controls'
import { WritingSkills, SkillsById, type SkillId, type SkillTask } from '@/lib/skill-mastery/catalog'
import type { DrillSession } from '@/lib/skill-mastery/drills'
import type { ErrorGroup, ErrorOccurrence, SkillState, SkillWorkspaceData } from '@/lib/skill-mastery/workspace-types'
import { fetchJson } from '@/lib/api/client'
import styles from './skills.module.css'

const endpoint = '/api/study-plan/skills'
const labels = { weak: '未掌握', consolidating: '巩固中', mastered: '已掌握' }
const groups = { task1: 'Task 1', task2: 'Task 2', language: '共用语言' }
const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeZone: 'Asia/Shanghai' })

async function fetchSkills<T>(url: string, body?: Record<string, unknown>): Promise<T> {
  return fetchJson<T>(url, {
    timeoutMs: body ? 55_000 : 15_000,
    ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
  })
}

export function SkillWorkspace({ record, attempt, skill, task }: { record?: string; attempt?: string; skill?: SkillId; task?: SkillTask }) {
  const { userId } = useUserSession()
  return (
    <WorkspaceFrame width="reading" aria-label="专项训练">
      <div className={styles.pageStack}>
        <nav className={styles.topNav} aria-label="错题与专项导航">
          <Link className="ds-button ds-button--secondary" href={record ? '/study-plan/errors?record=' + record : '/study-plan/errors'}>
            返回错题本
          </Link>
          {record && <Link className="ds-inline-link" href="/study-plan/errors/skills">全部专项</Link>}
          {record && <Link className="ds-inline-link" href={'/result?id=' + record}>查看本篇批改报告</Link>}
        </nav>
        {userId ? (
          <WorkspaceContent
            key={[userId, record, skill, task].join('/')}
            userId={userId}
            record={record}
            initialAttempt={attempt}
            initialSkill={skill}
            initialTask={task}
          />
        ) : (
          <p role="status" className={styles.muted}>正在读取学习记录…</p>
        )}
      </div>
    </WorkspaceFrame>
  )
}

function WorkspaceContent({ userId, record, initialAttempt, initialSkill, initialTask }: { userId: string; record?: string; initialAttempt?: string; initialSkill?: SkillId; initialTask?: SkillTask }) {
  const url = endpoint + (record ? '?record=' + record : '')
  const { data, error, mutate } = useSWR<SkillWorkspaceData>([url, userId], ([path]: [string, string]) => fetchSkills(path),
    { shouldRetryOnError: false })
  const [session, setSession] = useState<DrillSession | null>(null)
  const [restoreId, setRestoreId] = useState(initialAttempt)
  const restore = useSWR<{ session: DrillSession }>(restoreId ? [endpoint + '?id=' + restoreId, userId] : null,
    ([path]: [string, string]) => fetchSkills(path), { shouldRetryOnError: false, revalidateOnFocus: false })
  const active = session ?? restore.data?.session
  const [browseTab, setBrowseTab] = useState<'errors' | 'skills'>(() => (initialSkill ? 'skills' : 'errors'))
  const [filter, setFilter] = useState('active')
  const [languageTask, setLanguageTask] = useState<SkillTask>(initialTask ?? 'task2')
  const [kind, setKind] = useState<keyof typeof groups>(SkillsById.get(initialSkill ?? '')?.group ?? 'task1')
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const returnHeading = useRef<HTMLHeadingElement>(null)
  const [savedScroll, setSavedScroll] = useState(0)
  const activeId = active?.id ?? null

  useEffect(() => {
    if (activeId) heading.current?.focus()
  }, [activeId])

  const states = new Map(data?.states.map((state) => [state.skill_id, state]))
  const today = data?.asOf ?? 0
  const due = (item: ErrorGroup) => !item.due_at || Date.parse(item.due_at) <= today
  const archived = (item: ErrorGroup) => states.get(item.skill_id)?.status === 'mastered' && !due(item)
  const review = data?.groups.filter(due).sort((a, b) => String(a.due_at ?? '').localeCompare(String(b.due_at ?? '')))[0]
  const visible = data?.groups.filter((item) => filter === 'all' ||
    (filter === 'due' ? due(item) : filter === 'archived' ? archived(item) : !archived(item))) ?? []

  function changeSession(next: DrillSession | null) {
    setRestoreId(undefined)
    setSession(next)
    const current = new URL(window.location.href)
    if (next) current.searchParams.set('attempt', next.id)
    else current.searchParams.delete('attempt')
    window.history.replaceState(window.history.state, '', current)
  }

  async function start(skill: SkillId, pattern?: string, previousId?: string, task?: SkillTask) {
    if (busy) return
    const scroller = document.querySelector('.app-content')
    if (!active && scroller) setSavedScroll(scroller.scrollTop)
    setBusy(true)
    setFailure('')
    try {
      const result = await fetchSkills<{ session: DrillSession }>(endpoint, { action: 'start', skill, pattern, previousId, task })
      changeSession(result.session)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : '无法打开专项。')
    } finally {
      setBusy(false)
    }
  }

  function finishSession() {
    changeSession(null)
    setFailure('')
    const targetScroll = savedScroll
    requestAnimationFrame(() => {
      const scroller = document.querySelector('.app-content')
      if (scroller && targetScroll > 0) scroller.scrollTop = targetScroll
      returnHeading.current?.focus({ preventScroll: true })
    })
  }

  const alertMessage = failure || (restore.error ? '无法恢复专项作答，可从下方重新进入。' : '')

  // Focused training state: isolate DrillForm cleanly and hide browsing lists underneath!
  if (active) {
    return (
      <>
        {alertMessage ? <p role="alert" className={styles.alertBanner}>{alertMessage}</p> : null}
        <DrillForm
          key={active.id}
          value={active}
          heading={heading}
          nextBusy={busy}
          onUpdate={(result) => { changeSession(result); void mutate() }}
          onNext={() => {
            const next = active.pattern && states.get(active.exercise.skill)?.due_at &&
              record && visible.find((item) => item.pattern_id !== active.pattern && due(item))
            if (next) void start(next.skill_id, next.pattern_id, undefined, next.task_type ?? undefined)
            else void start(active.exercise.skill, active.pattern, active.id, active.task)
          }}
          onExit={finishSession}
        />
      </>
    )
  }

  return (
    <>
      {alertMessage ? <p role="alert" className={styles.alertBanner}>{alertMessage}</p> : null}

      <SegmentedControl
        label="学习模式切换"
        value={browseTab}
        onChange={(next) => setBrowseTab(next as 'errors' | 'skills')}
        options={[
          { value: 'errors', label: `错题复习${data?.groups.length ? ` (${data.groups.length})` : ''}` },
          { value: 'skills', label: `专项练习 (${WritingSkills.length})` }
        ]}
      />

      {browseTab === 'errors' ? (
        <Panel className={styles.sectionPanel}>
          <div className={styles.sectionHeader}>
            <h2 ref={returnHeading} tabIndex={-1} className={styles.sectionTitle}>错题复习</h2>
            {review ? (
              <Button busy={busy} onClick={() => void start(review.skill_id, review.pattern_id, undefined, review.task_type ?? undefined)}>
                开始到期复习
              </Button>
            ) : null}
          </div>
          {error && <p role="alert" className={styles.alertBanner}>记录暂时无法读取。 <Button variant="secondary" onClick={() => void mutate()}>重试</Button></p>}
          {!data && !error && <p role="status" className={styles.muted}>正在读取…</p>}
          {data && (
            <>
              <Toolbar label="错题复习筛选">
                <Select aria-label="显示范围" value={filter} onChange={(event) => setFilter(event.target.value)}>
                  <option value="active">待巩固</option>
                  <option value="due">待复习</option>
                  <option value="archived">已掌握归档</option>
                  <option value="all">全部错题</option>
                </Select>
              </Toolbar>
              {!visible.length ? (
                <p className={styles.muted}>
                  {record ? '本篇没有符合当前范围的有效错题。' : '当前范围暂无待复习错题，可切换至“专项练习”针对薄弱维度训练。'}
                </p>
              ) : (
                Object.entries(groups).map(([group, label]) => {
                  const members = visible.filter((item) => SkillsById.get(item.skill_id)?.group === group)
                  if (!members.length) return null
                  return (
                    <section key={group} className={styles.groupBlock}>
                      <h3 className={styles.groupTitle}>{label}</h3>
                      <ul className={styles.rows}>
                        {members.map((item) => (
                          <li key={item.pattern_id}>
                            <OccurrenceDetails
                              item={item}
                              record={record}
                              userId={userId}
                              onPractice={() => void start(item.skill_id, item.pattern_id, undefined, item.task_type ?? undefined)}
                              busy={busy}
                            />
                          </li>
                        ))}
                      </ul>
                    </section>
                  )
                })
              )}
            </>
          )}
        </Panel>
      ) : (
        <Panel className={styles.sectionPanel}>
          <div className={styles.sectionHeader}>
            <h2 ref={returnHeading} tabIndex={-1} className={styles.sectionTitle}>专项练习</h2>
          </div>
          <Toolbar label="专项技能筛选">
            <Select aria-label="技能类别" value={kind} onChange={(event) => setKind(event.target.value as keyof typeof groups)}>
              {Object.entries(groups).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </Select>
            {kind === 'language' && (
              <Select aria-label="写作场景" value={languageTask} onChange={(event) => setLanguageTask(event.target.value as SkillTask)}>
                <option value="task1">Task 1</option>
                <option value="task2">Task 2</option>
              </Select>
            )}
          </Toolbar>
          <ul className={styles.rows}>
            {WritingSkills.filter((skill) => skill.group === kind).map((skill) => (
              <li className={styles.skill} key={skill.id} id={'skill-' + skill.id}>
                <div className={styles.skillMeta}>
                  <strong>{skill.label}</strong>
                  <SkillStatus state={states.get(skill.id)} asOf={data?.asOf} />
                </div>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void start(skill.id, undefined, undefined, kind === 'language' ? languageTask : undefined)}
                  aria-label={`练习 ${skill.label}`}
                >
                  练习
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  )
}

function SkillStatus({ state, asOf }: { state?: SkillState; asOf?: number }) {
  if (asOf === undefined) return null
  return <p className={styles.muted}>{state ? labels[state.status] : '未评估'}
    {state?.due_at ? ' · ' + (Date.parse(state.due_at) <= asOf ? '待复习' : '复习 ' + date.format(new Date(state.due_at))) : ''}
  </p>
}

function OccurrenceDetails({ item, userId, record, onPractice, busy }: {
  item: ErrorGroup; userId: string; record?: string; onPractice: () => void; busy: boolean
}) {
  const [opened, setOpened] = useState(false)
  const [page, setPage] = useState(1)
  const query = new URLSearchParams({ pattern: item.pattern_id, page: String(page), ...(record ? { record } : {}) })
  const { data, error, mutate } = useSWR<{ occurrences: ErrorOccurrence[]; total: number }>(
    opened ? [endpoint + '?' + query, userId] : null,
    ([path]: [string, string]) => fetchSkills(path), { shouldRetryOnError: false })
  return <details className={styles.detail} onToggle={(event) => setOpened(event.currentTarget.open)}>
    <summary><strong>{item.label}</strong><span className={styles.muted}>{item.occurrences} 次 · {date.format(new Date(item.last_seen))}</span></summary>
    <div>
      <Button variant="secondary" disabled={busy} onClick={onPractice}>用新题练习</Button>
      {error && <p role="alert">无法读取错题。 <Button variant="secondary" onClick={() => void mutate()}>重试</Button></p>}
      {!data && !error && opened && <p role="status">正在读取发生记录…</p>}
      <ol className={styles.rows}>
        {data?.occurrences.map((item) => <li className={styles.occurrence} key={item.id}>
          <p className={styles.muted}>{date.format(new Date(item.occurred_at))}
            {item.paragraph && item.source_start !== null ? ` · 第 ${item.paragraph} 段 · 字符偏移 ${item.source_start}–${item.source_end}` : ' · 专项作答'}
          </p>
          {item.source_prompt && <p lang="en">{item.source_prompt}</p>}
          <p><span className={styles.muted}>原文 </span><span lang="en"><mark>{item.original}</mark></span></p>
          {item.delete_suggestion ? <p>建议删除该片段</p> : item.correction &&
            <p><span className={styles.muted}>建议 </span><span lang="en">{item.correction}</span></p>}
          <p>{item.explanation}</p>
          {item.essay_id && <Link href={'/result?id=' + item.essay_id}>查看原作文和批改</Link>}
        </li>)}
      </ol>
      {!!data && data.total > 20 && <nav aria-label={item.label + '发生记录分页'} className={styles.links}>
        <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</Button>
        <span>第 {page} 页</span>
        <Button variant="secondary" disabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>下一页</Button>
      </nav>}
    </div>
  </details>
}

function DrillForm({ value, heading, onUpdate, onNext, onExit, nextBusy }: {
  value: DrillSession
  heading: React.RefObject<HTMLHeadingElement | null>
  onUpdate: (value: DrillSession) => void
  onNext: () => void
  onExit: () => void
  nextBusy: boolean
}) {
  const { exercise, result } = value
  const source = exercise.source
  const [answer, setAnswer] = useState(value.answer ?? '')
  const [hint, setHint] = useState('')
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const headingId = useId()
  const formId = useId()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy.current || result) return
    busy.current = true
    setPending(true)
    setMessage('')
    try {
      const graded = await fetchSkills<{ session: DrillSession }>(endpoint, { action: 'submit', id: value.id, answer })
      onUpdate(graded.session)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '提交失败，请重试。')
      try {
        const latest = await fetchSkills<{ session: DrillSession }>(endpoint + '?id=' + value.id)
        if (latest.session.answer !== null) {
          setAnswer(latest.session.answer)
          onUpdate(latest.session)
        }
      } catch { /* The same answer can be retried once the connection is restored. */ }
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  async function showHint() {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setMessage('')
    try {
      const response = await fetchSkills<{ hint: string }>(endpoint, { action: 'hint', id: value.id })
      setHint(response.hint)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '无法读取提示。')
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  return (
    <Panel className={styles.drill} aria-labelledby={headingId}>
      <div className={styles.links}>
        <h2 id={headingId} ref={heading} tabIndex={-1} className={styles.sectionTitle}>{SkillsById.get(exercise.skill)?.label}</h2>
        <Button variant="secondary" onClick={onExit} disabled={pending}>退出训练</Button>
      </div>
      <p lang="en" className={styles.stem}>{exercise.stem}</p>
      {source?.taskType === 'task1' && (
        <Task1Visual
          chartType={source.questionType}
          chartSpec={source.chartSpec}
          processSpec={source.processSpec}
          mapSpec={source.mapSpec}
        />
      )}
      <form method="post" action={endpoint} aria-labelledby={headingId} onSubmit={(event) => void submit(event)}>
        {exercise.format === 'choice' ? (
          <fieldset className={styles.options} disabled={pending || value.answer !== null}>
            <legend>{exercise.instructions}</legend>
            {exercise.options?.map((option, index) => (
              <div key={option}>
                <input
                  type="radio"
                  name="answer"
                  id={formId + '-' + index}
                  value={option}
                  checked={answer === option}
                  onChange={() => setAnswer(option)}
                  required
                />
                <label lang="en" htmlFor={formId + '-' + index}>{option}</label>
              </div>
            ))}
          </fieldset>
        ) : (
          <label htmlFor={formId}>
            {exercise.instructions}
            {exercise.format === 'rewrite' || exercise.format === 'paragraph' ? (
              <Textarea
                lang="en"
                name="answer"
                id={formId}
                rows={5}
                maxLength={5000}
                required
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
                readOnly={pending || value.answer !== null}
              />
            ) : (
              <Input
                lang="en"
                name="answer"
                id={formId}
                required
                maxLength={5000}
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
                readOnly={pending || value.answer !== null}
              />
            )}
          </label>
        )}
        <div className={styles.links}>
          {!result && <Button type="submit" busy={pending}>{value.answer === null ? '提交作答' : '重试评分'}</Button>}
          {value.answer === null && !hint && <Button variant="secondary" type="button" disabled={pending} onClick={() => void showHint()}>查看提示</Button>}
        </div>
      </form>
      {(hint || result) ? (
        <div role="status" className={styles.statusBox}>
          {hint && <p className={styles.hintBox}>{hint}</p>}
          {result && (
            <div className={styles.feedback}>
              <strong>{result.score === 1 ? '回答正确' : result.score === 0.5 ? '部分正确' : '这道题还需要再巩固'}</strong>
              <p>{result.feedback}</p>
              <p><span className={styles.muted}>参考表达 </span><span lang="en">{result.example}</span></p>
            </div>
          )}
        </div>
      ) : null}
      {message ? <p role="alert" className={styles.alertBanner}>{message}</p> : null}
      {result && (
        <div className={styles.links}>
          <Button disabled={nextBusy} onClick={onNext}>下一题</Button>
          <Button variant="secondary" onClick={onExit}>返回列表</Button>
        </div>
      )}
    </Panel>
  )
}
