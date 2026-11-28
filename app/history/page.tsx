'use client'

import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { ConfirmDialog, EmptyState, useDebouncedValue, useToast } from '@/components/interaction-system'
import { PageSkeleton } from '@/components/loading/PageSkeleton'
import { GlassPanel, MaterialIcon } from '@/components/app-ui'
import { useUserSession } from '@/components/auth/UserSessionProvider'
import {
  TaskTypeLabels,
  deleteWritingRecord,
  formatBand,
  formatDate,
  restoreWritingRecord,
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

const HistoryCard = memo(function HistoryCard({ record, removing, onDelete }: { record: WritingRecordListItem; removing: boolean; onDelete: (record: WritingRecordListItem) => void }) {
  const taskLabel = TaskTypeLabels[record.taskType as WritingTaskType] ?? record.taskType
  const criteria = [
    { label: record.taskType === 'task1' ? '任务完成度' : '任务回应', value: formatBand(record.taScore ?? record.trScore ?? undefined) },
    { label: '连贯与衔接', value: formatBand(record.ccScore ?? undefined) },
    { label: '词汇资源', value: formatBand(record.lrScore ?? undefined) },
    { label: '语法', value: formatBand(record.graScore ?? undefined) }
  ]

  return (
    <article className={`history-card ui-hover-glow ${removing ? 'is-removing' : ''}`} inert={removing}>
      <div className="history-card-main">
        <div className="history-card-meta">
          <span className="task-badge">{taskLabel}</span>
          {record.processingStatus && record.processingStatus !== 'complete' ? (
            <span className={`task-badge ${record.processingStatus === 'partial' ? '' : 'is-custom'}`}>
              {record.processingStatus === 'failed' ? '批改失败' : record.processingStatus === 'partial' ? '部分批注未生成' : '处理中'}
            </span>
          ) : null}
          {record.studyPlanTaskId ? (
            <span className="task-badge" style={{ background: 'rgba(0, 88, 188, 0.1)', color: '#0058bc', borderColor: 'rgba(0, 88, 188, 0.2)' }}>
              <MaterialIcon name="school" size={12} /> 学习计划
            </span>
          ) : null}
          <span className="ui-label history-date">
            <MaterialIcon name="calendar_today" size={16} />
            {formatDate(record.submittedAt)}
          </span>
        </div>
        <h2 className="ui-title-md">{record.title}</h2>
        <p className="history-summary">
          {record.summary?.replace(/\bcollocations?\b/gi, '词语搭配') || (record.overallBand ? '本次批改已完成，可查看详情。' : '暂无总分。')}
        </p>
      </div>

      <div className="history-score">
        <strong>{formatBand(record.overallBand ?? undefined)}</strong>
        <div className="history-criteria" aria-label="四项分数">
          {criteria.map((item) => (
            <span key={item.label}>{item.label} {item.value}</span>
          ))}
        </div>
        <div className="history-buttons">
          <a className="ui-secondary-button" href={`/result?id=${record.id}`}>
            查看详情
          </a>
          <button className="danger-link history-delete" type="button" aria-label="删除记录" onClick={() => onDelete(record)}>
            <MaterialIcon name="delete" size={18} />
          </button>
        </div>
      </div>
    </article>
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
  const [pendingDelete, setPendingDelete] = useState<WritingRecordListItem | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState('')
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
        }>
        if (stored.taskFilter) setTaskFilter(stored.taskFilter)
        if (stored.rangeFilter) setRangeFilter(stored.rangeFilter)
        if (stored.sortFilter) setSortFilter(stored.sortFilter)
        if (stored.scoreFilter) setScoreFilter(stored.scoreFilter)
        setQuery(new URLSearchParams(window.location.search).get('q') || stored.query || '')
      } catch {
        setQuery(new URLSearchParams(window.location.search).get('q') || '')
      }
      setPreferencesLoaded(true)
    })
  }, [userId])

  useEffect(() => {
    if (!preferencesLoaded || !userId) return
    window.localStorage.setItem(userScopedStorageKey(HistoryFilterStorageKey, userId), JSON.stringify({ taskFilter, rangeFilter, sortFilter, scoreFilter, query }))
  }, [preferencesLoaded, query, rangeFilter, scoreFilter, sortFilter, taskFilter, userId])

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
        const taskMatches = taskFilter === 'all' || record.taskType === taskFilter
        const textMatches =
          !normalized ||
          `${record.title} ${TaskTypeLabels[record.taskType as WritingTaskType] ?? ''} ${record.summary || ''}`.toLowerCase().includes(normalized)
        return taskMatches && inDateRange(record, rangeFilter) && matchesScore(record, scoreFilter) && textMatches
      })
      return filtered.sort((a, b) => {
        if (sortFilter === 'oldest') return new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime()
        if (sortFilter === 'score-high') return (scoreValue(b.overallBand ?? undefined) ?? 0) - (scoreValue(a.overallBand ?? undefined) ?? 0)
        if (sortFilter === 'score-low') return (scoreValue(a.overallBand ?? undefined) ?? 0) - (scoreValue(b.overallBand ?? undefined) ?? 0)
        return new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
      })
    },
    [debouncedQuery, rangeFilter, records, scoreFilter, sortFilter, taskFilter]
  )

  const filterOptions: Array<{ id: TaskFilter; label: string }> = [
    { id: 'all', label: 'IELTS Academic' },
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
    if (!pendingDelete || !userId || removingId) return
    const recordToDelete = pendingDelete
    setDeleteError('')
    setRemovingId(recordToDelete.id)
    const reduceMotion = document.documentElement.classList.contains('reduce-motion') ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    window.setTimeout(() => {
      void deleteWritingRecord(userId, recordToDelete.id).then((deleted) => {
        setRemovingId(null)
        setPendingDelete(null)
        if (!deleted) return
        pushToast({
          kind: 'warning',
          title: '记录已删除',
          message: '短时间内可以撤销。',
          actionLabel: '撤销',
          onAction: () => {
            void restoreWritingRecord(userId, deleted).then(() => {
              pushToast({ kind: 'success', title: '已恢复记录' })
              void refreshList()
            })
          },
          durationMs: 8000
        })
      }).catch((error) => {
        setRemovingId(null)
        setDeleteError(error instanceof Error ? `删除失败。${error.message}` : '删除失败，请稍后重试。')
      })
    }, reduceMotion ? 0 : 220)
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
        <header className="studio-page-heading">
          <h2>写作历史</h2>
          <p>查找已提交的作文，回看原文、批注和评分。</p>
        </header>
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
              <select className="filter-select" value={rangeFilter} onChange={(event) => setRangeFilter(event.target.value as RangeFilter)}>
                <option value="7">最近 7 天</option>
                <option value="30">最近 30 天</option>
                <option value="year">今年</option>
                <option value="all">全部时间</option>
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
            visibleRecords.map((record) => (
              <HistoryCard key={record.id} record={record} removing={removingId === record.id} onDelete={setPendingDelete} />
            ))
          ) : (
            <EmptyState title="暂无匹配记录" message="请调整搜索或筛选条件，或完成一次批改后再查看。" href="/practice" action="开始练习" />
          )}
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="删除这条练习记录？"
        message={deleteError || '删除后会先从列表移除，短时间内可以点击“撤销”恢复。'}
        error={Boolean(deleteError)}
        confirmLabel={removingId ? '删除中…' : '删除'}
        busy={Boolean(removingId)}
        cancelLabel="取消"
        tone="danger"
        onCancel={() => {
          setDeleteError('')
          setPendingDelete(null)
        }}
        onConfirm={confirmDelete}
      />
    </main>
  )
}
