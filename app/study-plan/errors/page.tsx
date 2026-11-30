'use client'

import { WorkspaceFrame } from '@/components/ui/WorkspaceControls'
import { Button, Select, Panel } from '@/components/ui/controls'
import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import { useRouteState } from '@/lib/use-route-state'
import { Icon } from '@/components/app-ui'
import { useUserSession } from '@/components/auth/UserSessionProvider'
import { canPractice, errorPatternTitle, notebookDate } from './notebook-format'
import { NotebookDetails, type NotebookDetailActions } from './NotebookDetails'
import { ErrorReviewSession, type ReviewQuestion } from './ErrorReviewSession'
import { notebookErrorMessage, notebookFetcher, notebookJson, notebookRequest } from '@/lib/error-notebook-client'
import {
  ErrorCategoryLabels, ErrorCategoryGroups, ErrorCategoryGroupLabels, ErrorExerciseLabels, ErrorPatternStatusLabels,
  type ErrorExercise, type ErrorNotebookOverview, type ErrorNotebookPageData, type ErrorNotebookPattern
} from '@/lib/error-notebook-types'
import styles from './notebook.module.css'

const endpoint = '/api/study-plan/errors'

type BackfillStatus = { totalRecords: number; extractedRecords: number; remainingRecords: number }
type BackfillResult = { processed: number; remaining: number; failed: number }

export default function ErrorNotebookPage() {
  const { userId } = useUserSession()
  const [scope, setScope] = useState<string | null | undefined>(undefined)

  useEffect(() => {
    const syncScope = () => setScope(new URLSearchParams(window.location.search).get('record') || null)
    window.queueMicrotask(syncScope)
    window.addEventListener('popstate', syncScope)
    return () => window.removeEventListener('popstate', syncScope)
  }, [])

  if (!userId || scope === undefined) return <NotebookFrame><p role="status">正在加载错题本…</p></NotebookFrame>
  return <ErrorNotebook key={userId + '/' + (scope ?? '')} userId={userId} recordId={scope} onClearScope={() => {
    const url = new URL(window.location.href)
    url.searchParams.delete('record')
    window.history.replaceState(window.history.state, '', url)
    setScope(null)
  }} />
}

function NotebookFrame({ children }: { children: React.ReactNode }) {
  return (
    <WorkspaceFrame width="wide" aria-label="错题本">
      <div className="ds-stack">{children}</div>
    </WorkspaceFrame>
  )
}

function ErrorNotebook({ userId, recordId, onClearScope }: { userId: string; recordId: string | null; onClearScope: () => void }) {
  const route = `/study-plan/errors/${recordId ?? ''}`
  const [category, setCategory] = useRouteState(userId, route, 'category', '')
  const [status, setStatus] = useRouteState(userId, route, 'status', '')
  const [sort, setSort] = useRouteState(userId, route, 'sort', 'recent')
  const [page, setPage] = useRouteState(userId, route, 'page', 1)
  const [selectedId, setSelectedId] = useRouteState<string | null>(userId, route, 'open-record', null)
  const [queue, setQueue] = useState<ReviewQuestion[] | null>(null)
  const [queueLoading, setQueueLoading] = useState(false)
  const [queueError, setQueueError] = useState('')
  const dailyRequest = useRef(false)
  const [archiveError, setArchiveError] = useState('')
  const [archiving, setArchiving] = useState<string | null>(null)
  const archiveRequest = useRef(false)
  const categoryFilter = useRef<HTMLSelectElement>(null)

  const scope = recordId ? { writingRecordId: recordId } : undefined
  const params = new URLSearchParams({ ...scope, sort, page: String(page) })
  if (category) params.set('category', category)
  if (status) params.set('status', status)
  const overviewQuery = new URLSearchParams({ ...scope, overview: '1' })
  const { data, error, isLoading, mutate } = useSWR<ErrorNotebookPageData>([
    `${endpoint}?${params}`, userId
  ], notebookFetcher, { revalidateOnFocus: false, shouldRetryOnError: false })
  const { data: overview, error: overviewError, mutate: refreshOverview } = useSWR<ErrorNotebookOverview>([
    `${endpoint}?${overviewQuery}`, userId
  ], notebookFetcher, { shouldRetryOnError: false })

  const selected = data?.patterns?.find((pattern) => pattern.id === selectedId)

  function refresh() {
    void mutate()
    void refreshOverview()
  }

  function changeCategory(value: string) {
    setCategory(value)
    setPage(1)
  }

  function clearFilters() {
    setCategory('')
    setStatus('')
    setSort('recent')
    setPage(1)
    categoryFilter.current?.focus()
  }

  function showDetails(pattern: ErrorNotebookPattern) {
    setSelectedId(pattern.id)
  }

  function startPractice(pattern: ErrorNotebookPattern) {
    if (!canPractice(pattern)) return
    const list = data?.patterns ?? []
    const index = list.findIndex((item) => item.id === pattern.id)
    const others = index < 0 ? [] : list.slice(index + 1).filter(canPractice)
    setSelectedId(null)
    setQueue([{ pattern }, ...others.map((item) => ({ pattern: item }))])
  }

  async function startToday() {
    if (dailyRequest.current) return
    dailyRequest.current = true
    setQueueError('')
    setQueueLoading(true)
    try {
      const query = new URLSearchParams({ ...scope, due: '1', limit: '100' })
      const first = await notebookRequest<ErrorNotebookPageData>(`${endpoint}?${query}`)
      const allDue = [...first.patterns]
      for (let nextPage = 2; nextPage <= Math.ceil(first.total / first.limit); nextPage += 1) {
        query.set('page', String(nextPage))
        const next = await notebookRequest<ErrorNotebookPageData>(`${endpoint}?${query}`)
        allDue.push(...next.patterns)
      }
      const available = new Map(allDue.filter(canPractice)
        .map((pattern) => [pattern.id, { pattern }]))
      if (available.size) setQueue(Array.from(available.values()))
      else {
        setQueueError('当前范围的到期错题已复习完。')
        void refreshOverview()
      }
    } catch (error) {
      setQueueError(notebookErrorMessage(error, '今日复习加载失败，请重试。'))
    } finally {
      setQueueLoading(false)
      dailyRequest.current = false
    }
  }

  async function archive(pattern: ErrorNotebookPattern) {
    if (archiveRequest.current) return
    archiveRequest.current = true
    setArchiving(pattern.id)
    setArchiveError('')
    try {
      await notebookRequest(`${endpoint}/${pattern.id}/review`, notebookJson('PATCH', { archived: pattern.status !== 'archived' }))
      if (data?.patterns.length === 1 && page > 1 && status) setPage(page - 1)
      refresh()
    } catch (error) {
      setArchiveError(notebookErrorMessage(error, '状态更新失败，请重试。'))
    } finally {
      archiveRequest.current = false
      setArchiving(null)
    }
  }

  function startGenerated(pattern: ErrorNotebookPattern, exercise: ErrorExercise, exerciseToken: string) {
    setSelectedId(null)
    setQueue([{ pattern, generated: { exercise, exerciseToken } }])
  }

  const filtersActive = !!category || !!status || sort !== 'recent' || page > 1
  const results = data?.patterns ?? []
  const pagination = data && Math.ceil(data.total / data.limit)
  const detailActions: NotebookDetailActions = { onStart: startPractice, onGenerated: startGenerated }

  return (
    <NotebookFrame>
      <div className="ds-stack">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <p style={{ margin: 0, fontSize: 14, color: 'var(--ds-muted)' }}>
            自动收录批改中的高频语法、词汇与结构错题，支持间隔复习与专项强化。
          </p>
          <a className="ds-button ds-button--secondary" href={recordId ? `/study-plan/errors/skills?record=${encodeURIComponent(recordId)}` : '/study-plan/errors/skills'}>
            写作专项与错题复习
          </a>
        </div>
        {recordId ? (
          <div className={styles.scope}>
            <a href={`/result?id=${encodeURIComponent(recordId)}`}>{overview?.recordTitle || '查看本篇批改报告'}</a>
            <Button type="button" variant="secondary" onClick={onClearScope}>查看全部错题</Button>
          </div>
        ) : null}
        <div className={styles.stats}>
          {overview && (
            <dl aria-label={recordId ? '本篇作文统计' : '全部作文统计'}>
              <div><dt>错题</dt><dd>{overview.total}</dd></div>
              <div><dt>今日待复习</dt><dd>{overview.due}</dd></div>
              <div><dt>已掌握</dt><dd>{overview.mastered}</dd></div>
            </dl>
          )}
          {overviewError && (
            <div className={styles.inline}>
              <span role="alert">学习统计加载失败。</span>
              <Button type="button" variant="secondary" onClick={() => void refreshOverview()}>重试统计</Button>
            </div>
          )}
          {!!overview?.due && (
            <Button variant="primary" type="button" onClick={startToday} disabled={queueLoading}>
              <Icon name="play_arrow" size={18} />
              {queueLoading ? '正在加载复习…' : '开始今日复习'}
            </Button>
          )}
        </div>
        {queueError && <p role="status">{queueError}</p>}
      </div>

      <search className="ds-panel ds-inset ds-filter-grid ds-filter-grid--compact" aria-label="错题筛选">
        <div className="ds-field-group">
          <label htmlFor="notebook-filter-start">分类</label>
          <Select id="notebook-filter-start" ref={categoryFilter} value={category} onChange={(event) => changeCategory(event.target.value)}>
            <option value="">全部分类</option>
            {Object.entries(ErrorCategoryGroups).map(([group, categories]) => (
              <optgroup key={group} label={ErrorCategoryGroupLabels[group]}>
                {categories.map((item) => <option key={item} value={item}>{ErrorCategoryLabels[item]}</option>)}
              </optgroup>
            ))}
          </Select>
        </div>
        <div className="ds-field-group">
          <label htmlFor="notebook-filter-status">状态</label>
          <Select id="notebook-filter-status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1) }}>
            <option value="">全部状态</option>
            {Object.entries(ErrorPatternStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </div>
        <div className="ds-field-group">
          <label htmlFor="notebook-filter-sort">排序</label>
          <Select id="notebook-filter-sort" value={sort} onChange={(event) => { setSort(event.target.value); setPage(1) }}>
            <option value="recent">最近出现</option>
            <option value="count">出现作文数</option>
            <option value="mastery">掌握度</option>
          </Select>
        </div>
      </search>

      {archiveError && <p className={styles.failure} role="alert">{archiveError}</p>}

      <section className={styles.results} aria-label="错题列表" aria-busy={isLoading}>
        {isLoading ? <Panel className={styles.empty}><p role="status">正在加载错题…</p></Panel>
          : error ? (
            <Panel className={styles.empty}>
              <h2 className="ui-title-md" aria-live="assertive">错题加载失败</h2>
              <Button variant="secondary" type="button" onClick={() => void mutate()}>重新加载</Button>
            </Panel>
          ) : results.length === 0 ? (
            <Panel className={styles.empty}>
              {filtersActive ? (
                <>
                  <h2 className="ui-title-md" aria-live="polite">没有符合条件的错题</h2>
                  <Button variant="secondary" type="button" onClick={clearFilters}>清除筛选</Button>
                </>
              ) : (
                <>
                  <h2 className="ui-title-md" aria-live="polite">{recordId ? '本篇暂无错题' : '尚未收录任何错题'}</h2>
                  <p className="ui-body-md">{recordId
                    ? '可以返回批改报告确认本篇的收录状态。'
                    : '可在批改报告中收录错题，也可在这里分析待处理的历史作文。'}</p>
                  <a className="ds-button ds-button--secondary" href={recordId ? `/result?id=${encodeURIComponent(recordId)}` : '/history'}>
                    {recordId ? '返回批改报告' : '查看写作历史'}
                  </a>
                </>
              )}
            </Panel>
          ) : results.map((pattern) => (
            <PatternCard key={pattern.id} pattern={pattern} onDetails={() => showDetails(pattern)}
              onPractice={() => startPractice(pattern)} onArchive={() => void archive(pattern)} archiving={archiving === pattern.id} />
          ))}
      </section>

      {!error && pagination && pagination > 1 ? (
        <nav className={styles.pagination} aria-label="错题分页">
          <Button variant="secondary" type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</Button>
          <span>第 {page} 页，共 {pagination} 页</span>
          <Button variant="secondary" type="button" disabled={page >= pagination} onClick={() => setPage(page + 1)}>下一页</Button>
        </nav>
      ) : null}


      <div className={styles.utilities}>
        {!recordId && <HistoryAnalysis userId={userId} onAnalyzed={refresh} />}
        {overview && overview.total > 0 && (
          <NotebookInsights overview={overview} scoped={!!recordId} onCategory={(value) => {
            changeCategory(value)
            setStatus('')
            categoryFilter.current?.focus()
          }} />
        )}
      </div>

      {selected && (
        <NotebookDetails pattern={selected} userId={userId} recordId={recordId} actions={detailActions} onClose={() => setSelectedId(null)} />
      )}
      {queue && (
        <ErrorReviewSession questions={queue} recordId={recordId} onSaved={refresh} onClose={() => setQueue(null)} />
      )}
    </NotebookFrame>
  )
}

function PatternCard({ pattern, onDetails, onPractice, onArchive, archiving }: {
  pattern: ErrorNotebookPattern
  onDetails: () => void
  onPractice: () => void
  onArchive: () => void
  archiving: boolean
}) {
  const title = errorPatternTitle(pattern)
  const category = ErrorCategoryLabels[pattern.category] ?? '其他'
  const kind = pattern.exercise?.kind
  const knowledgePoint = pattern.subcategory?.trim()
  const canReview = canPractice(pattern)

  return (
    <Panel className={`error-pattern-card ${styles.card}`}>
      <div className={styles.cardBody}>
        <div className={styles.cardTitle}>
          <h2 className="ui-title-md">{title}</h2>
          {title !== category && <span className="task-badge">{category}</span>}
          <span className={styles.state} data-state={pattern.status}>{ErrorPatternStatusLabels[pattern.status]}</span>
        </div>
        {kind === 'delete' ? <p className={styles.knowledgePoint}>建议删除</p>
          : knowledgePoint && knowledgePoint !== title && knowledgePoint !== category
            ? <p className={styles.knowledgePoint}>知识点 · {knowledgePoint}</p>
            : kind && ErrorExerciseLabels[kind] !== title && <p className={styles.knowledgePoint}>{ErrorExerciseLabels[kind]}</p>}
        {pattern.exampleWrong && <p className={styles.original} lang="en">{pattern.exampleWrong}</p>}
        <div className={styles.meta}>
          <span>出现在 {pattern.occurrenceCount} 篇作文中</span>
          {canReview && pattern.nextReviewAt && <span>{pattern.isDue ? '今日待复习' : `下次复习 ${notebookDate(pattern.nextReviewAt)}`}</span>}
        </div>
      </div>
      <div className={styles.actions}>
        {canReview && <Button variant="primary" type="button" onClick={onPractice}>开始练习</Button>}
        <Button type="button" variant="secondary" onClick={onDetails}>查看解析</Button>
        {pattern.sourceRecordId && <a className={styles.textAction} href={`/result?id=${pattern.sourceRecordId}`}>查看来源</a>}
        <button className={styles.textAction} type="button" disabled={archiving} onClick={onArchive}>
          {archiving ? '更新中…' : pattern.status === 'archived' ? '恢复' : '归档'}
        </button>
      </div>
    </Panel>
  )
}

function HistoryAnalysis({ userId, onAnalyzed }: { userId: string; onAnalyzed: () => void }) {
  const { data, error, mutate } = useSWR<BackfillStatus>([
    `${endpoint}/backfill/status`, userId
  ], notebookFetcher, { shouldRetryOnError: false, revalidateOnFocus: false })
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const pending = useRef(false)

  async function analyze() {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setFailure('')
    setMessage('')
    try {
      const result = await notebookRequest<BackfillResult>(`${endpoint}/backfill`, { method: 'POST' })
      if (result.processed > 0) {
        setMessage(`已分析 ${result.processed} 篇，还剩 ${result.remaining} 篇。`)
        onAnalyzed()
      } else if (!result.failed && result.remaining === 0) setMessage('历史作文已分析完毕。')
      if (result.failed) setFailure(`${result.failed} 篇分析失败，请重试。`)
      await mutate()
    } catch (error) {
      setFailure(notebookErrorMessage(error, '历史作文分析失败，请重试。'))
    } finally {
      setBusy(false)
      pending.current = false
    }
  }

  const remaining = data?.remainingRecords ?? 0
  if (!remaining && !error && !message && !failure) return null
  return (
    <details className={styles.disclosure}>
      <summary>历史作文分析 {remaining > 0 && <span>· {remaining} 篇</span>}</summary>
      <div className={styles.disclosureBody}>
        {data && <p className="ui-body-md">已分析 {data.extractedRecords} / {data.totalRecords} 篇。每次最多分析 3 篇。</p>}
        {error && <p className={styles.failure} role="alert">历史作文进度加载失败。</p>}
        {failure && <p className={styles.failure} role="alert">{failure}</p>}
        {message && <p className="ui-body-md" role="status">{message}</p>}
        {error ? (
          <Button variant="secondary" type="button" onClick={() => void mutate()}>重试读取进度</Button>
        ) : remaining > 0 && (
          <Button variant="secondary" type="button" disabled={busy} onClick={analyze}>
            {busy ? '正在分析…' : failure ? '重试分析' : '分析历史作文'}
          </Button>
        )}
      </div>
    </details>
  )
}

function NotebookInsights({ overview, scoped, onCategory }: {
  overview: ErrorNotebookOverview
  scoped: boolean
  onCategory: (value: string) => void
}) {
  const peak = Math.max(1, ...overview.trend.map(({ essays }) => essays ?? 0))
  return (
    <details className={styles.disclosure}>
      <summary>学习统计</summary>
      <div className={`${styles.disclosureBody} ${styles.insights}`}>
        {overview.frequent.length > 0 && (
          <section>
            <h2 className="ui-title-md">高频知识点</h2>
            <ul>{overview.frequent.map(({ category, essays }) => (
              <li key={category}>
                <button type="button" className={styles.textAction} onClick={() => onCategory(category)}>{ErrorCategoryLabels[category]}</button>
                <span>{essays} 篇作文</span>
              </li>
            ))}</ul>
          </section>
        )}
        {overview.recurring.length > 0 && (
          <section>
            <h2 className="ui-title-md">反复出现的错误</h2>
            {scoped && <p className="ui-body-md">本篇错题在全部作文中的出现情况</p>}
            <ul>{overview.recurring.map(({ id, category, essays, relapses }) => (
              <li key={id}><span>{ErrorCategoryLabels[category]}</span><span>出现在 {essays} 篇作文中{relapses > 0 && ` · 复习后再出现 ${relapses} 篇`}</span></li>
            ))}</ul>
          </section>
        )}
        {overview.recentlyMastered.length > 0 && (
          <section>
            <h2 className="ui-title-md">最近掌握的知识点</h2>
            <ul>{overview.recentlyMastered.map(({ id, category, masteredAt }) => (
              <li key={id}><span>{ErrorCategoryLabels[category]}</span><span>{notebookDate(masteredAt)}</span></li>
            ))}</ul>
          </section>
        )}
        <section>
          <h2 className="ui-title-md">按题型统计有错题的报告</h2>
          <ul>
            <li><span>Task 1</span><span>{overview.byTask.task1 ?? 0} 篇</span></li>
            <li><span>Task 2</span><span>{overview.byTask.task2 ?? 0} 篇</span></li>
            <li><span>完整模考</span><span>{overview.byTask.mock ?? 0} 份</span></li>
          </ul>
        </section>
        {!scoped && overview.trend.length > 0 && (
          <section className={styles.trend}>
            <h2 className="ui-title-md">近 8 周错题趋势</h2>
            <p className="ui-body-md">按提交周统计有错题的报告数</p>
            <ol>{overview.trend.map(({ week, essays }) => (
              <li key={week}><span>{week.slice(5)}</span><meter min={0} max={peak} value={essays ?? 0} aria-hidden="true" /><span>{essays ?? 0} 篇</span></li>
            ))}</ol>
          </section>
        )}
      </div>
    </details>
  )
}
