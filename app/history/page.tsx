'use client'

import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { RefreshCw } from 'lucide-react'
import { ConfirmDialog, EmptyState, useDebouncedValue, useToast } from '@/components/interaction-system'
import { PageSkeleton } from '@/components/loading/PageSkeleton'
import { GlassPanel, MaterialIcon } from '@/components/app-ui'
import { QuestionTypeLabels } from '@/lib/ielts-questions'
import styles from './history.module.css'
import { useUserSession } from '@/components/auth/UserSessionProvider'
import {
  TaskTypeLabels,
  deleteWritingRecord,
  formatBand,
  formatDate,
  scoreValue,
  type WritingRecordListItem,
  type WritingTaskType
} from '@/lib/writing-records'
import { useWritingRecordList } from '@/lib/user-route-cache'
import { userScopedStorageKey } from '@/lib/user-storage'

type TaskFilter = 'all' | WritingTaskType
type RangeFilter = '7' | '30' | 'year' | 'all'
type SortFilter = 'newest' | 'oldest' | 'score-high' | 'score-low'
type ScoreFilter = 'all' | 'below6' | '6to7' | 'above7'

const HistoryFilterStorageKey = 'ielts-writing-history-filters-v1'

function inDateRange(record: WritingRecordListItem, range: RangeFilter) {
  if (range === 'all') return true
  const submitted = new Date(record.submittedAt).getTime()
  const now = Date.now()
  if (range === 'year') {
    return new Date(record.submittedAt).getFullYear() === new Date().getFullYear()
  }
  const days = Number(range)
  return now - submitted <= days * 24 * 60 * 60 * 1000
}

function matchesScore(record: WritingRecordListItem, scoreFilter: ScoreFilter) {
  if (scoreFilter === 'all') return true
  const score = scoreValue(record.overallBand ?? undefined)
  if (score === null) return false
  if (scoreFilter === 'below6') return score < 6
  if (scoreFilter === '6to7') return score >= 6 && score < 7
  return score >= 7
}

const HistoryCard = memo(function HistoryCard({ record, deleting, onDelete }: { record: WritingRecordListItem; deleting: boolean; onDelete: (record: WritingRecordListItem) => void }) {
  const taskLabel = TaskTypeLabels[record.taskType as WritingTaskType] ?? record.taskType
  const criteria = [
    ...(record.taskType !== 'task2' ? [{ label: 'TA', value: formatBand(record.taScore ?? undefined) }] : []),
    ...(record.taskType !== 'task1' ? [{ label: 'TR', value: formatBand(record.trScore ?? undefined) }] : []),
    { label: 'CC', value: formatBand(record.ccScore ?? undefined) },
    { label: 'LR', value: formatBand(record.lrScore ?? undefined) },
    { label: 'GRA', value: formatBand(record.graScore ?? undefined) }
  ]

  return (
    <li className={`history-card ${styles.row}`}>
      <div className={styles.description}>
        <h2>{record.title}</h2>
        <div className={styles.metadata}>
          <span>{taskLabel}</span>
          <time dateTime={record.submittedAt}>{formatDate(record.submittedAt)}</time>
          {record.processingStatus === 'failed' && <span>批改失败</span>}
          {record.processingStatus === 'partial' && <span>部分完成</span>}
        </div>
      </div>
      <div className={styles.score}><span>Overall</span><strong>{formatBand(record.overallBand ?? undefined)}</strong></div>
      <dl className={styles.criteria} aria-label="分项评分">
        {criteria.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <div className={styles.actions}>
        <Link className="ui-secondary-button" href={`/result?id=${record.id}`}>查看详情</Link>
        <Link className={styles.pdf} href={`/result/print/${record.id}`} prefetch={false} aria-label={`导出 ${record.title} PDF`}>PDF</Link>
        <button className="danger-link history-delete" type="button" aria-label={`删除记录 ${record.title}`} disabled={deleting} onClick={() => onDelete(record)}>
          <MaterialIcon name="delete" size={18} />
        </button>
      </div>
    </li>
  )
})

export default function HistoryPage() {
  const { pushToast } = useToast()
  const { userId, status: sessionStatus, retryAuth } = useUserSession()
  const { records, isLoading, error, refreshList } = useWritingRecordList(userId)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [preferencesLoaded, setPreferencesLoaded] = useState(false)
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('all')
  const [rangeFilter, setRangeFilter] = useState<RangeFilter>('all')
  const [sortFilter, setSortFilter] = useState<SortFilter>('newest')
  const [scoreFilter, setScoreFilter] = useState<ScoreFilter>('all')
  const [query, setQuery] = useState('')
  const [questionFilter, setQuestionFilter] = useState('all')
  const [pendingDelete, setPendingDelete] = useState<WritingRecordListItem | null>(null)
  const [pendingRemoval, setPendingRemoval] = useState<string | null>(null)
  const debouncedQuery = useDebouncedValue(query, 220)

  useEffect(() => {
    if (!userId) return
    window.queueMicrotask(() => {
      try {
        const stored = JSON.parse(window.localStorage.getItem(userScopedStorageKey(HistoryFilterStorageKey, userId)) || '{}') as Partial<{
          taskFilter: TaskFilter
          rangeFilter: RangeFilter
          sortFilter: SortFilter
          scoreFilter: ScoreFilter
          query: string
          questionFilter: string
        }>
        if (stored.taskFilter) setTaskFilter(stored.taskFilter)
        if (stored.rangeFilter) setRangeFilter(stored.rangeFilter)
        if (stored.sortFilter) setSortFilter(stored.sortFilter)
        if (stored.scoreFilter) setScoreFilter(stored.scoreFilter)
        if (stored.questionFilter) setQuestionFilter(stored.questionFilter)
        setQuery(new URLSearchParams(window.location.search).get('q') || stored.query || '')
      } catch {
        setQuery(new URLSearchParams(window.location.search).get('q') || '')
      }
      setPreferencesLoaded(true)
    })
  }, [userId])

  useEffect(() => {
    if (!preferencesLoaded || !userId) return
    window.localStorage.setItem(userScopedStorageKey(HistoryFilterStorageKey, userId), JSON.stringify({ taskFilter, rangeFilter, sortFilter, scoreFilter, questionFilter, query }))
  }, [preferencesLoaded, query, questionFilter, rangeFilter, scoreFilter, sortFilter, taskFilter, userId])

  const handleRefresh = useCallback(async () => {
    if (isRefreshing) return
    setIsRefreshing(true)
    try {
      await refreshList()
      localStorage.setItem('ielts-writing-analytics-invalidated-at', String(Date.now()))
      window.dispatchEvent(new CustomEvent('ielts-writing-analytics-invalidated'))
    } catch (caught) {
      pushToast({
        kind: 'error',
        title: '刷新失败',
        message: caught instanceof Error ? caught.message : '请稍后重试。'
      })
    } finally {
      setIsRefreshing(false)
    }
  }, [isRefreshing, pushToast, refreshList])

  const visibleRecords = useMemo(
    () => {
      const normalized = debouncedQuery.trim().toLowerCase()
      const filtered = records.filter((record) => {
        if (record.id === pendingRemoval) return false
        const taskMatches = taskFilter === 'all' || record.taskType === taskFilter
        const textMatches =
          !normalized ||
          `${record.title} ${TaskTypeLabels[record.taskType as WritingTaskType] ?? ''} ${record.summary || ''}`.toLowerCase().includes(normalized)
        const questionMatches = questionFilter === 'all' || record.questionTypes?.includes(questionFilter)
        return taskMatches && questionMatches && inDateRange(record, rangeFilter) && matchesScore(record, scoreFilter) && textMatches
      })
      return filtered.sort((a, b) => {
        if (sortFilter === 'oldest') return new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime()
        if (sortFilter === 'score-high' || sortFilter === 'score-low') {
          const first = scoreValue(a.overallBand ?? undefined)
          const second = scoreValue(b.overallBand ?? undefined)
          if (first === null) return second === null ? 0 : 1
          if (second === null) return -1
          return sortFilter === 'score-high' ? second - first : first - second
        }
        return new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
      })
    },
    [debouncedQuery, pendingRemoval, questionFilter, rangeFilter, records, scoreFilter, sortFilter, taskFilter]
  )

  const filterOptions: Array<{ id: TaskFilter; label: string }> = [
    { id: 'all', label: '全部任务' },
    { id: 'task1', label: 'IELTS Task 1' },
    { id: 'task2', label: 'IELTS Task 2' },
    { id: 'mock', label: '完整模考' }
  ]

  const scoreOptions: Array<{ id: ScoreFilter; label: string }> = [
    { id: 'all', label: '全部分数' },
    { id: 'below6', label: '< 6.0' },
    { id: '6to7', label: '6.0–6.9' },
    { id: 'above7', label: '7.0+' }
  ]

  function confirmDelete() {
    if (!pendingDelete || !userId || pendingRemoval) return
    const { id } = pendingDelete
    setPendingDelete(null)
    setPendingRemoval(id)

    const finalize = window.setTimeout(() => {
      void deleteWritingRecord(userId, id).then(() => refreshList()).catch((error) => {
        pushToast({ kind: 'error', title: '删除失败', message: error instanceof Error ? error.message : '请稍后重试。' })
      }).finally(() => setPendingRemoval(null))
    }, 8000)

    pushToast({
      kind: 'warning', title: '记录已从列表移除', actionLabel: '撤销', durationMs: 8000,
      onAction: () => {
        window.clearTimeout(finalize)
        setPendingRemoval(null)
      }
    })
  }

  if (!preferencesLoaded || sessionStatus === 'loading' || isLoading) return <PageSkeleton />

  if (error) {
    return (
      <main className="ui-page" data-main-content tabIndex={-1}>
        <section className="history-main">
          <GlassPanel level={2} className="empty-state" style={{ textAlign: 'center', padding: 48 }}>
            <MaterialIcon name="error" size={48} />
            <h2 className="ui-title-headline" style={{ marginTop: 16 }}>历史记录加载失败</h2>
            <p className="ui-body" style={{ marginTop: 8, color: 'var(--on-surface-variant, #5a5f6a)' }}>
              {error.message || '网络异常或登录状态已过期，请重试。'}
            </p>
            <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 16 }}>
              <button className="ui-primary-button" type="button" onClick={handleRefresh}>重新加载</button>
              <button className="ui-secondary-button" type="button" onClick={() => retryAuth()}>重新验证登录</button>
            </div>
          </GlassPanel>
        </section>
      </main>
    )
  }

  return (
    <main className="ui-page" data-main-content tabIndex={-1}>
      <section className="history-main">
        <div className="history-toolbar">
          <label className="history-search">
            <MaterialIcon name="search" size={18} />
            <input
              data-search-input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索题目或批改记录"
              aria-label="搜索历史记录"
            />
          </label>
          <select className="filter-select" value={sortFilter} onChange={(event) => setSortFilter(event.target.value as SortFilter)} aria-label="排序方式">
            <option value="newest">最新优先</option>
            <option value="oldest">最早优先</option>
            <option value="score-high">分数从高到低</option>
            <option value="score-low">分数从低到高</option>
          </select>
          <button
            className="ui-secondary-button history-refresh-btn"
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing}
            aria-label="刷新记录"
          >
            <RefreshCw size={16} className={isRefreshing ? 'is-spinning' : ''} />
            <span>{isRefreshing ? '刷新中…' : '刷新记录'}</span>
          </button>
          <span className="ui-label">{visibleRecords.length} / {records.length}</span>
        </div>

        <aside>
          <GlassPanel className="history-filters">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--primary)' }}>
              <MaterialIcon name="tune" />
              <h2 className="ui-title-md">筛选条件</h2>
            </div>

            <div className="filter-group">
              <h3 className="ui-label">考试类型</h3>
              {filterOptions.map((option) => (
                <button
                  key={option.id}
                  className={`filter-option ${taskFilter === option.id ? 'is-active' : ''}`}
                  type="button"
                  aria-pressed={taskFilter === option.id}
                  onClick={() => setTaskFilter(option.id)}
                >
                  <span className="filter-box">
                    {taskFilter === option.id ? <MaterialIcon name="check" size={14} /> : null}
                  </span>
                  <span>{option.label}</span>
                </button>
              ))}
            </div>

            <div className="filter-group">
              <h3 className="ui-label">时间范围</h3>
              <select aria-label="时间范围" className="filter-select" value={rangeFilter} onChange={(event) => setRangeFilter(event.target.value as RangeFilter)}>
                <option value="7">最近 7 天</option>
                <option value="30">最近 30 天</option>
                <option value="year">今年</option>
                <option value="all">全部时间</option>
              </select>
            </div>

            <div className="filter-group">
              <label className="ui-label" htmlFor="history-question-filter">题型</label>
              <select id="history-question-filter" className="filter-select" value={questionFilter}
                onChange={(event) => setQuestionFilter(event.target.value)}>
                <option value="all">全部题型</option>
                {Array.from(new Set(records.flatMap((record) => record.questionTypes ?? []))).filter((type) => type !== 'mock').sort()
                  .map((type) => <option key={type} value={type}>{QuestionTypeLabels[type as keyof typeof QuestionTypeLabels] ?? type}</option>)}
              </select>
            </div>

            <div className="filter-group">
              <h3 className="ui-label">分数范围</h3>
              <div className="score-range-row">
                {scoreOptions.map((option) => (
                  <button
                    key={option.id}
                    className={`filter-chip ${scoreFilter === option.id ? 'is-active' : ''}`}
                    type="button"
                    aria-pressed={scoreFilter === option.id}
                    onClick={() => setScoreFilter(option.id)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          </GlassPanel>
        </aside>

        <div className="history-list">
          {visibleRecords.length > 0 ? (
            <ul className={styles.list} role="list">
              {visibleRecords.map((record) => (
                <HistoryCard key={record.id} record={record} deleting={Boolean(pendingRemoval)} onDelete={setPendingDelete} />
              ))}
            </ul>
          ) : (
            <EmptyState title="暂无匹配记录" message="请调整搜索或筛选条件，或完成一次批改后再查看。" href="/practice" action="开始练习" />
          )}
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="删除这条练习记录？"
        message="确认后有 8 秒可撤销，随后删除记录。"
        confirmLabel="删除"
        cancelLabel="取消"
        tone="danger"
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
      />
    </main>
  )
}
