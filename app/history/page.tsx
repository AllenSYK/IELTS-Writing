'use client'

import { memo, useCallback, useMemo, useState } from 'react'
import Link from 'next/link'
import { RefreshCw } from 'lucide-react'
import { WorkspaceFrame, Toolbar, SearchInput } from '@/components/ui/WorkspaceControls'
import { Button, Select, Panel } from '@/components/ui/controls'
import { ConfirmDialog, EmptyState, useDebouncedValue, useToast } from '@/components/interaction-system'
import { PageSkeleton } from '@/components/loading/PageSkeleton'
import { Icon } from '@/components/app-ui'
import { QuestionTypeLabels } from '@/lib/ielts-questions'
import { useRouteState } from '@/lib/use-route-state'
import { useUserSession } from '@/components/auth/UserSessionProvider'
import { getBeijingDateKey, addDaysToDateKey } from '@/lib/date-utils'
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
import styles from './history.module.css'

type TaskFilter = 'all' | WritingTaskType
type RangeFilter = '7' | '30' | 'year' | 'all'
type SortFilter = 'newest' | 'oldest' | 'score-high' | 'score-low'
type ScoreFilter = 'all' | 'below6' | '6to7' | 'above7'

function inDateRange(record: WritingRecordListItem, range: RangeFilter) {
  if (range === 'all') return true
  const submittedKey = getBeijingDateKey(record.submittedAt)
  const todayKey = getBeijingDateKey()
  if (range === 'year') {
    return submittedKey.slice(0, 4) === todayKey.slice(0, 4)
  }
  const cutoff = addDaysToDateKey(todayKey, -Number(range))
  return submittedKey >= cutoff
}

function validScore(raw: string | null | undefined, status?: string): number | null {
  if (status === 'failed') return null
  const val = scoreValue(raw ?? undefined)
  if (val === null || !Number.isFinite(val) || val <= 0 || val > 9) return null
  return val
}

function matchesScore(record: WritingRecordListItem, scoreFilter: ScoreFilter) {
  if (scoreFilter === 'all') return true
  const score = validScore(record.overallBand, record.processingStatus)
  if (score === null) return false
  if (scoreFilter === 'below6') return score < 6
  if (scoreFilter === '6to7') return score >= 6 && score < 7
  return score >= 7
}

const HistoryRow = memo(function HistoryRow({
  record,
  deleting,
  onDelete
}: {
  record: WritingRecordListItem
  deleting: boolean
  onDelete: (record: WritingRecordListItem) => void
}) {
  const taskLabel = TaskTypeLabels[record.taskType as WritingTaskType] ?? record.taskType
  const isFailed = record.processingStatus === 'failed'
  const overallDisplay = isFailed ? '—' : formatBand(record.overallBand ?? undefined)
  const criteria = [
    ...(record.taskType !== 'task2' ? [{ label: 'TA', value: isFailed ? '—' : formatBand(record.taScore ?? undefined) }] : []),
    ...(record.taskType !== 'task1' ? [{ label: 'TR', value: isFailed ? '—' : formatBand(record.trScore ?? undefined) }] : []),
    { label: 'CC', value: isFailed ? '—' : formatBand(record.ccScore ?? undefined) },
    { label: 'LR', value: isFailed ? '—' : formatBand(record.lrScore ?? undefined) },
    { label: 'GRA', value: isFailed ? '—' : formatBand(record.graScore ?? undefined) }
  ]

  return (
    <li className={styles.row}>
      <div className={styles.description}>
        <h2>{record.title || '未命名练习'}</h2>
        <div className={styles.metadata}>
          <span>{taskLabel}</span>
          <span>·</span>
          <time dateTime={record.submittedAt}>{formatDate(record.submittedAt)}</time>
          {isFailed && <span className={styles.statusDanger}>· 批改失败</span>}
          {record.processingStatus === 'partial' && <span className={styles.statusWarn}>· 部分完成</span>}
        </div>
      </div>
      <div className={styles.score}>
        <span>Overall</span>
        <strong>{overallDisplay}</strong>
      </div>
      <dl className={styles.criteria} aria-label="分项评分">
        {criteria.map(({ label, value }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className={styles.actions}>
        <Link className={`ds-button ds-button--secondary ${styles.actionBtn}`} href={`/result?id=${record.id}`}>
          查看详情
        </Link>
        <Link className={styles.pdf} href={`/result/print/${record.id}`} prefetch={false} aria-label={`导出 ${record.title} PDF`}>
          PDF
        </Link>
        <button
          className={`danger-link ${styles.deleteBtn}`}
          type="button"
          aria-label={`删除记录 ${record.title}`}
          disabled={deleting}
          onClick={() => onDelete(record)}
        >
          <Icon name="delete" size={16} />
        </button>
      </div>
    </li>
  )
})

export default function HistoryPage() {
  const { pushToast } = useToast()
  const { userId, status: sessionStatus, retryAuth } = useUserSession()
  const { records, isLoading, error, refreshList } = useWritingRecordList(userId)
  const route = '/history'
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [taskFilter, setTaskFilter] = useRouteState<TaskFilter>(userId, route, 'task', 'all')
  const [rangeFilter, setRangeFilter] = useRouteState<RangeFilter>(userId, route, 'range', 'all')
  const [sortFilter, setSortFilter] = useRouteState<SortFilter>(userId, route, 'sort', 'newest')
  const [scoreFilter, setScoreFilter] = useRouteState<ScoreFilter>(userId, route, 'score', 'all')
  const [query, setQuery] = useRouteState(userId, route, 'query', '')
  const [questionFilter, setQuestionFilter] = useRouteState(userId, route, 'question', 'all')
  const [pendingDelete, setPendingDelete] = useState<WritingRecordListItem | null>(null)
  const [pendingRemoval, setPendingRemoval] = useState<string | null>(null)
  const debouncedQuery = useDebouncedValue(query, 220)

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

  const visibleRecords = useMemo(() => {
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
        const first = validScore(a.overallBand, a.processingStatus)
        const second = validScore(b.overallBand, b.processingStatus)
        if (first === null) return second === null ? 0 : 1
        if (second === null) return -1
        return sortFilter === 'score-high' ? second - first : first - second
      }
      return new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
    })
  }, [debouncedQuery, pendingRemoval, questionFilter, rangeFilter, records, scoreFilter, sortFilter, taskFilter])

  const hasActiveFilters = Boolean(
    query.trim() || taskFilter !== 'all' || rangeFilter !== 'all' || scoreFilter !== 'all' || questionFilter !== 'all'
  )

  function clearFilters() {
    setQuery('')
    setTaskFilter('all')
    setRangeFilter('all')
    setScoreFilter('all')
    setQuestionFilter('all')
    setSortFilter('newest')
  }

  function confirmDelete() {
    if (!pendingDelete || !userId || pendingRemoval) return
    const { id } = pendingDelete
    setPendingDelete(null)
    setPendingRemoval(id)

    const finalize = window.setTimeout(() => {
      void deleteWritingRecord(userId, id).then(() => refreshList()).catch((err) => {
        pushToast({ kind: 'error', title: '删除失败', message: err instanceof Error ? err.message : '请稍后重试。' })
      }).finally(() => setPendingRemoval(null))
    }, 8000)

    pushToast({
      kind: 'warning',
      title: '记录已从列表移除',
      actionLabel: '撤销',
      durationMs: 8000,
      onAction: () => {
        window.clearTimeout(finalize)
        setPendingRemoval(null)
      }
    })
  }

  if (sessionStatus === 'loading' || isLoading) return <PageSkeleton />

  if (error) {
    return (
      <WorkspaceFrame width="wide" aria-label="历史记录">
        <Panel className={styles.errorPanel}>
          <Icon name="error" size={32} />
          <h2>历史记录加载失败</h2>
          <p>{error.message || '网络异常或登录状态已过期，请重试。'}</p>
          <div className={styles.actions}>
            <Button variant="primary" type="button" onClick={handleRefresh}>重新加载</Button>
            <Button variant="secondary" type="button" onClick={() => retryAuth()}>重新验证登录</Button>
          </div>
        </Panel>
      </WorkspaceFrame>
    )
  }

  const questionTypes = Array.from(new Set(records.flatMap((record) => record.questionTypes ?? [])))
    .filter((type) => type !== 'mock')
    .sort()

  return (
    <WorkspaceFrame width="wide" aria-label="历史记录">
      <div className={styles.pageStack}>
        <search aria-label="筛选历史记录" className={styles.filterBlock}>
          <Toolbar label="历史记录工具栏">
            <SearchInput
              data-search-input
              aria-label="搜索历史记录"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索题目或批改记录"
            />
            <Select aria-label="考试类型" value={taskFilter} onChange={(event) => setTaskFilter(event.target.value as TaskFilter)}>
              <option value="all">全部任务</option>
              <option value="task1">Task 1</option>
              <option value="task2">Task 2</option>
              <option value="mock">完整模考</option>
            </Select>
            <Select aria-label="时间范围" value={rangeFilter} onChange={(event) => setRangeFilter(event.target.value as RangeFilter)}>
              <option value="all">全部时间</option>
              <option value="7">近 7 天</option>
              <option value="30">近 30 天</option>
              <option value="year">今年</option>
            </Select>
            {questionTypes.length > 0 && (
              <Select aria-label="题型" value={questionFilter} onChange={(event) => setQuestionFilter(event.target.value)}>
                <option value="all">全部题型</option>
                {questionTypes.map((type) => (
                  <option key={type} value={type}>{QuestionTypeLabels[type as keyof typeof QuestionTypeLabels] ?? type}</option>
                ))}
              </Select>
            )}
            <Select aria-label="分数范围" value={scoreFilter} onChange={(event) => setScoreFilter(event.target.value as ScoreFilter)}>
              <option value="all">全部分数</option>
              <option value="below6">&lt; 6.0</option>
              <option value="6to7">6.0–6.9</option>
              <option value="above7">7.0+</option>
            </Select>
            <Select aria-label="排序方式" value={sortFilter} onChange={(event) => setSortFilter(event.target.value as SortFilter)}>
              <option value="newest">最新优先</option>
              <option value="oldest">最早优先</option>
              <option value="score-high">分数从高到低</option>
              <option value="score-low">分数从低到高</option>
            </Select>
            <Button variant="secondary" type="button" onClick={handleRefresh} busy={isRefreshing}>
              <RefreshCw size={15} aria-hidden="true" />
              {isRefreshing ? '刷新中…' : '刷新'}
            </Button>
          </Toolbar>

          <div className={styles.countBar}>
            <p className={styles.countText} role="status">
              共 {records.length} 条记录{hasActiveFilters ? `，当前匹配 ${visibleRecords.length} 条` : ''}
            </p>
            {hasActiveFilters ? (
              <Button variant="quiet" type="button" onClick={clearFilters}>清除筛选</Button>
            ) : null}
          </div>
        </search>

        {visibleRecords.length > 0 ? (
          <ul className={styles.list} role="list">
            {visibleRecords.map((record) => (
              <HistoryRow key={record.id} record={record} deleting={Boolean(pendingRemoval)} onDelete={setPendingDelete} />
            ))}
          </ul>
        ) : (
          <EmptyState
            title={hasActiveFilters ? '没有符合筛选条件的记录' : '暂无写作记录'}
            message={hasActiveFilters ? '尝试调整筛选条件或清除关键词。' : '完成一次写作批改后，历史成绩与逐句批注会保存在这里。'}
            href="/practice"
            action="开始练习"
          />
        )}
      </div>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="删除这条练习记录？"
        message="确认后有 8 秒可撤销，随后将从账号记录中移除。"
        confirmLabel="删除"
        cancelLabel="取消"
        tone="danger"
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
      />
    </WorkspaceFrame>
  )
}
