'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import { safeSourceUrl } from '@/lib/question-bank/source-metadata'
import { fetchJson } from '@/lib/api/client'
import { useRouteState } from '@/lib/use-route-state'
import { ErrorState } from '@/components/ui/controls'
import { GlassPanel, MaterialIcon } from '@/components/app-ui'
import { PastPaperPageSkeleton, PastPaperSkeleton, QuestionBankLoadingStatus } from '@/components/loading/PastPaperSkeleton'
import { useUserSession } from '@/components/auth/UserSessionProvider'
import type { PastPaperListItem, PastPaperFrequencyLevel, ExamSession, ExamMode, QuestionCompleteness } from '@/lib/past-paper-types'
import {
  PastPaperFrequencyLabels,
  PastPaperSourceTypeLabels,
  PastPaperSourceFilterOptions,
  Task1VisualTypeLabels,
  Task2QuestionTypeLabels,
  PastPaperTopicLabels,
  ExamSessionLabels,
  ExamModeLabels,
  CompletenessLabels,
  AppearanceFrequencyLabels
} from '@/lib/past-paper-types'

type SortMode = 'random' | 'newest' | 'frequency' | 'difficulty_asc' | 'difficulty_desc'

const SortOptions: Array<{ value: SortMode; label: string }> = [
  { value: 'random', label: '随机浏览' },
  { value: 'newest', label: '最新收录' },
  { value: 'frequency', label: '高频优先' },
  { value: 'difficulty_asc', label: '难度从低到高' },
  { value: 'difficulty_desc', label: '难度从高到低' }
]

type Filters = {
  taskType: string
  frequencyLevel: string
  sourceType: string
  task1VisualType: string
  task2QuestionType: string
  topic: string
  year: string
  search: string
  examSession: string
  examMode: string
  completeness: string
  region: string
  examDateFrom: string
  examDateTo: string
}

const defaultFilters: Filters = {
  taskType: 'all',
  frequencyLevel: 'all',
  sourceType: 'all',
  task1VisualType: 'all',
  task2QuestionType: 'all',
  topic: 'all',
  year: 'all',
  search: '',
  examSession: 'all',
  examMode: 'all',
  completeness: 'all',
  region: '',
  examDateFrom: '',
  examDateTo: ''
}

function countActiveFilters(filters: Filters): number {
  let count = 0
  for (const [key, val] of Object.entries(filters)) {
    if (key === 'search') { if (val) count++ }
    else if (val && val !== 'all') count++
  }
  return count
}

type PapersResponse = { success?: boolean; items?: PastPaperListItem[]; total?: number; sort?: string; seed?: string | null }

function generateSeed(): string {
  return Math.random().toString(36).slice(2, 10)
}

export default function PastPapersPage() {
  const { userId, status: sessionStatus } = useUserSession()
  const route = '/ielts/past-papers'
  const [page, setPage] = useRouteState(userId, route, 'page', 1)
  const [filters, setFilters] = useRouteState(userId, route, 'filters', defaultFilters)
  const [searchInput, setSearchInput] = useRouteState(userId, route, 'search-input', '')
  const [showAdvanced, setShowAdvanced] = useRouteState(userId, route, 'advanced', false)
  const [availableYears, setAvailableYears] = useState<number[]>([])
  const [sort, setSort] = useRouteState<SortMode>(userId, route, 'sort', 'random')
  const [seed, setSeed] = useRouteState(userId, route, 'seed', '')

  useEffect(() => {
    if (userId && !seed) setSeed(generateSeed())
  }, [userId, seed, setSeed])
  const [loadingHint, setLoadingHint] = useState<string>('')
  const activeRequestRef = useRef<AbortController | null>(null)

  const pageSize = 12

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    void fetchJson<{ success: boolean; years: number[] }>('/api/past-papers/years', { signal: controller.signal, timeoutMs: 15000 })
      .then((data) => {
        if (!controller.signal.aborted && data.success && Array.isArray(data.years)) {
          setAvailableYears(data.years)
        }
      })
      .catch(() => {})
    return () => controller.abort()
  }, [userId])

  useEffect(() => () => {
    activeRequestRef.current?.abort()
  }, [])

  // Stable SWR key includes seed for random sort
  const swrKey = userId && (sort !== 'random' || seed) ? ['past-papers', userId, sort, seed, page, filters] : null
  const { data, error, isLoading, mutate } = useSWR(swrKey, async (): Promise<PapersResponse> => {
    const params = new URLSearchParams()
    params.set('page', String(page))
    params.set('pageSize', String(pageSize))
    params.set('sort', sort)
    if (sort === 'random' && seed) params.set('seed', seed)
    if (filters.taskType !== 'all') params.set('taskType', filters.taskType)
    if (filters.frequencyLevel !== 'all') params.set('frequencyLevel', filters.frequencyLevel)
    if (filters.sourceType !== 'all') params.set('sourceType', filters.sourceType)
    if (filters.task1VisualType !== 'all') params.set('task1VisualType', filters.task1VisualType)
    if (filters.task2QuestionType !== 'all') params.set('task2QuestionType', filters.task2QuestionType)
    if (filters.topic !== 'all') params.set('topic', filters.topic)
    if (filters.year !== 'all') params.set('year', filters.year)
    if (filters.search) params.set('search', filters.search)
    if (filters.examSession !== 'all') params.set('examSession', filters.examSession)
    if (filters.examMode !== 'all') params.set('examMode', filters.examMode)
    if (filters.completeness !== 'all') params.set('completeness', filters.completeness)
    if (filters.region) params.set('region', filters.region)
    if (filters.examDateFrom) params.set('examDateFrom', filters.examDateFrom)
    if (filters.examDateTo) params.set('examDateTo', filters.examDateTo)

    activeRequestRef.current?.abort()
    const request = new AbortController()
    activeRequestRef.current = request
    try {
      return await fetchJson<PapersResponse>(`/api/past-papers?${params}`, { signal: request.signal, timeoutMs: 15000 })
    } finally {
      if (activeRequestRef.current === request) activeRequestRef.current = null
    }
  }, {
    revalidateOnReconnect: true,
    dedupingInterval: 2000
  })

  // Loading hint timer
  useEffect(() => {
    if (!isLoading) {
      return
    }

    const startTime = Date.now()

    const timer = setInterval(() => {
      const elapsed = Date.now() - startTime
      if (elapsed > 8000) {
        setLoadingHint('加载时间较长，仍在等待响应…')
      } else if (elapsed > 3000) {
        setLoadingHint('题库数据较多，正在继续加载…')
      } else {
        setLoadingHint('正在加载题库…')
      }
    }, 1000)

    return () => {
      clearInterval(timer)
      setLoadingHint('')
    }
  }, [isLoading])

  const items = data?.items ?? []
  const total = data?.total ?? 0
  const hasData = data !== undefined && !error
  const activeFilterCount = countActiveFilters(filters)

  function updateFilter<K extends keyof Filters>(key: K, value: Filters[K]) {
    setFilters((prev) => ({ ...prev, [key]: value }))
    setPage(1)
  }

  function clearAllFilters() {
    setFilters(defaultFilters)
    setSearchInput('')
    setPage(1)
  }

  function handleSearch() {
    updateFilter('search', searchInput)
  }

  function handleSortChange(newSort: SortMode) {
    setSort(newSort)
    setPage(1)
    if (newSort === 'random') {
      setSeed(generateSeed())
    }
  }

  function handleShuffle() {
    setSeed(generateSeed())
    setPage(1)
  }

  const totalPages = Math.ceil(total / pageSize)

  if (sessionStatus === 'loading') return <PastPaperPageSkeleton />
  if (!userId) return (
    <main className="ui-page" data-main-content tabIndex={-1}>
      <p>登录后可以继续浏览真题。</p>
      <Link className="ds-button" href="/login?next=%2Fielts%2Fpast-papers">重新登录</Link>
    </main>
  )

  if (error) {
    return (
      <main className="ui-page" data-main-content tabIndex={-1}>
        <section className="analytics-main" style={{ paddingTop: 40 }}>
          <header className="page-section-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <a href="/practice" className="ui-secondary-button">
                <MaterialIcon name="arrow_back" size={18} />
                返回写作练习
              </a>
            </div>
          </header>
          <ErrorState title="题库暂时加载失败" onRetry={() => void mutate()}>
            {error instanceof Error ? error.message : '请检查网络后重试。'}
          </ErrorState>
        </section>
      </main>
    )
  }

  const yearOptions = availableYears.length > 0
    ? availableYears.map((y) => ({ value: String(y), label: String(y) }))
    : Array.from({ length: 12 }, (_, i) => 2025 - i).map((y) => ({ value: String(y), label: String(y) }))

  return (
    <main className="ui-page" data-main-content tabIndex={-1}>
      <section className="analytics-main" style={{ paddingTop: 40 }}>
        <header className="page-section-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <a href="/practice" className="ui-secondary-button">
              <MaterialIcon name="arrow_back" size={18} />
              返回写作练习
            </a>
          </div>
        </header>

        <GlassPanel style={{ padding: 20 }}>
          {/* Sort selector and shuffle button */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 13, color: 'var(--on-surface-variant)' }}>排序</span>
              <select
                className="filter-select"
                value={sort}
                onChange={(e) => handleSortChange(e.target.value as SortMode)}
                style={{ padding: '6px 10px', borderRadius: 8, fontSize: 13 }}
              >
                {SortOptions.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
              </select>
            </label>
            {sort === 'random' && (
              <button className="ui-secondary-button" type="button" onClick={handleShuffle} style={{ fontSize: 13, padding: '6px 12px' }}>
                <MaterialIcon name="shuffle" size={16} />
                换一批
              </button>
            )}
            {sort === 'random' && (
              <span className="ui-label" style={{ color: 'var(--on-surface-variant)' }}>
                每次浏览顺序不同，翻页不会重复
              </span>
            )}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
            <FilterSelect label="任务类型" value={filters.taskType} onChange={(v) => updateFilter('taskType', v)}
              options={[{ value: 'all', label: '全部' }, { value: 'task1', label: 'Task 1' }, { value: 'task2', label: 'Task 2' }, { value: 'full_test', label: '完整套题' }]} />

            <FilterSelect label="频率" value={filters.frequencyLevel} onChange={(v) => updateFilter('frequencyLevel', v)}
              options={[{ value: 'all', label: '全部' }, ...Object.entries(PastPaperFrequencyLabels).map(([k, v]) => ({ value: k, label: v }))]} />

            <FilterSelect label="来源" value={filters.sourceType} onChange={(v) => updateFilter('sourceType', v)}
              options={[{ value: 'all', label: '全部' }, ...PastPaperSourceFilterOptions]} />

            <FilterSelect label="场次" value={filters.examSession} onChange={(v) => updateFilter('examSession', v)}
              options={[{ value: 'all', label: '全部场次' }, ...Object.entries(ExamSessionLabels).map(([k, v]) => ({ value: k, label: v }))]} />

            <FilterSelect label="考试形式" value={filters.examMode} onChange={(v) => updateFilter('examMode', v)}
              options={[{ value: 'all', label: '全部' }, ...Object.entries(ExamModeLabels).map(([k, v]) => ({ value: k, label: v }))]} />

            <FilterSelect label="完整度" value={filters.completeness} onChange={(v) => updateFilter('completeness', v)}
              options={[{ value: 'all', label: '全部' }, ...Object.entries(CompletenessLabels).map(([k, v]) => ({ value: k, label: v }))]} />
          </div>

          <button
            className="ui-secondary-button"
            type="button"
            onClick={() => setShowAdvanced(!showAdvanced)}
            style={{ marginBottom: 12, fontSize: 13 }}
          >
            {showAdvanced ? '收起高级筛选' : '展开高级筛选'}
          </button>

          {showAdvanced && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
              <FilterSelect label="Task 1 类型" value={filters.task1VisualType} onChange={(v) => updateFilter('task1VisualType', v)}
                options={[{ value: 'all', label: '全部' }, ...Object.entries(Task1VisualTypeLabels).map(([k, v]) => ({ value: k, label: v }))]} />

              <FilterSelect label="Task 2 题型" value={filters.task2QuestionType} onChange={(v) => updateFilter('task2QuestionType', v)}
                options={[{ value: 'all', label: '全部' }, ...Object.entries(Task2QuestionTypeLabels).map(([k, v]) => ({ value: k, label: v }))]} />

              <FilterSelect label="主题" value={filters.topic} onChange={(v) => updateFilter('topic', v)}
                options={[{ value: 'all', label: '全部' }, ...Object.entries(PastPaperTopicLabels).map(([k, v]) => ({ value: k, label: v }))]} />

              <FilterSelect label="年份" value={filters.year} onChange={(v) => updateFilter('year', v)}
                options={[{ value: 'all', label: '全部年份' }, ...yearOptions]} />

              <label>
                <span>考试地区 </span>
                <input type="text" value={filters.region ?? ''} maxLength={100}
                  onChange={(e) => updateFilter('region', e.target.value)} />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 12, color: 'var(--on-surface-variant)' }}>考试日期从</span>
                <input
                  type="date"
                  value={filters.examDateFrom}
                  onChange={(e) => updateFilter('examDateFrom', e.target.value)}
                  style={{ padding: '6px 10px', borderRadius: 8, fontSize: 13, border: '1px solid var(--outline-variant)' }}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 12, color: 'var(--on-surface-variant)' }}>到</span>
                <input
                  type="date"
                  value={filters.examDateTo}
                  onChange={(e) => updateFilter('examDateTo', e.target.value)}
                  style={{ padding: '6px 10px', borderRadius: 8, fontSize: 13, border: '1px solid var(--outline-variant)' }}
                />
              </label>
            </div>
          )}

          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="history-search"
              style={{ flex: 1, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--outline-variant)' }}
              placeholder="搜索题目、关键词、来源"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            />
            <button className="ui-secondary-button" type="button" onClick={handleSearch}>搜索</button>
            {activeFilterCount > 0 && (
              <button className="ui-secondary-button" type="button" onClick={clearAllFilters}>
                清除筛选{activeFilterCount > 0 ? `（${activeFilterCount}）` : ''}
              </button>
            )}
          </div>
        </GlassPanel>

        {isLoading ? (
          <>
            <QuestionBankLoadingStatus message={loadingHint || '正在加载题库…'} />
            <PastPaperSkeleton count={6} />
            {loadingHint && loadingHint.includes('重试') && (
              <div style={{ display: 'flex', justifyContent: 'center', padding: '16px 0' }}>
                <button className="ui-secondary-button" type="button" onClick={() => void mutate()}>
                  <MaterialIcon name="refresh" size={18} />
                  手动重试
                </button>
              </div>
            )}
          </>
        ) : items.length === 0 ? (
          <GlassPanel level={2} className="empty-state">
            <MaterialIcon name="inbox" size={28} />
            <h2 className="ui-title-md">{hasData && activeFilterCount > 0 ? '没有符合当前筛选条件的真题' : '暂无已发布真题'}</h2>
            <p className="ui-body-md">{hasData && activeFilterCount > 0 ? '请调整筛选条件或搜索词。' : '暂时还没有已发布的真题。'}</p>
            {activeFilterCount > 0 && (
              <button className="ui-secondary-button" type="button" style={{ marginTop: 12 }} onClick={clearAllFilters}>
                清除全部筛选
              </button>
            )}
          </GlassPanel>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 16 }}>
            {items.map((item) => (
              <PaperCard key={item.id} item={item} />
            ))}
          </div>
        )}

        {totalPages > 1 && (
          <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginTop: 16 }}>
            <button type="button" className="ui-secondary-button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>上一页</button>
            <span className="ui-label" style={{ alignSelf: 'center' }}>{page} / {totalPages}</span>
            <button type="button" className="ui-secondary-button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>下一页</button>
          </div>
        )}
      </section>
    </main>
  )
}

function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: Array<{ value: string; label: string }> }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{ fontSize: 12, color: 'var(--on-surface-variant)' }}>{label}</span>
      <select
        className="filter-select"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        style={{ padding: '6px 10px', borderRadius: 8, fontSize: 13 }}
      >
        {options.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
      </select>
    </label>
  )
}

function getFrequencyDisplay(item: PastPaperListItem): { label: string; source: string } | null {
  // Use appearanceFrequency if available, fall back to frequencyLevel
  if (item.appearanceFrequency) {
    const label = AppearanceFrequencyLabels[item.appearanceFrequency] ?? item.appearanceFrequency
    const source = item.frequencySource === 'verified' ? '已核实' : item.frequencySource === 'platform_estimate' ? '平台参考' : ''
    return { label, source }
  }
  if (item.frequencyLevel) {
    return { label: PastPaperFrequencyLabels[item.frequencyLevel as PastPaperFrequencyLevel] ?? item.frequencyLevel, source: '' }
  }
  return null
}

function getSessionDisplay(item: PastPaperListItem): { label: string; isSynthetic: boolean } | null {
  if (item.examSessionLabel) {
    // If we have a label, check if it's a synthetic session
    const isSynthetic = !item.examSession || item.examSession === 'unknown'
    return { label: item.examSessionLabel, isSynthetic }
  }
  if (item.examSession && item.examSession !== 'unknown') {
    return { label: ExamSessionLabels[item.examSession as ExamSession], isSynthetic: false }
  }
  return null
}

function PaperCard({ item }: { item: PastPaperListItem }) {
  const freq = getFrequencyDisplay(item)
  const session = getSessionDisplay(item)
  const taskLabel = item.taskType === 'task1_academic' || item.taskType === 'task1_general' ? 'Task 1' : item.taskType === 'task2' ? 'Task 2' : '完整套题'
  const completenessLabel = item.completeness ? CompletenessLabels[item.completeness as QuestionCompleteness] : null
  const sourceUrl = safeSourceUrl(item.sourceUrl)
  const indexedAt = (item.displayPublishedAt || item.createdAt)?.slice(0, 10)
  const sourceLabel = item.sourceType === 'official' && item.sourceReliability !== 'confirmed'
    ? '官方材料（待核实）' : PastPaperSourceTypeLabels[item.sourceType]
  const occurrences = item.occurrences || []

  const isIncomplete = item.completeness === 'partial' || item.completeness === 'summary_only' || item.completeness === 'missing'
  const canPractice = !isIncomplete || item.taskType === 'task2'

  return (
    <GlassPanel className="ui-hover-glow" style={{ padding: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <span className="task-badge">{taskLabel}</span>
          {freq && (
            <span className="task-badge is-custom" title={freq.source || undefined}>
              {freq.label}
              {freq.source && <span style={{ fontSize: 10, opacity: 0.7, marginLeft: 3 }}>({freq.source})</span>}
            </span>
          )}
          {item.sourceType && <span className="ui-label">{sourceLabel ?? item.sourceType}</span>}
        </div>
        {completenessLabel && (
          <span className="task-badge" style={{ fontSize: 11, background: isIncomplete ? 'var(--error-container)' : undefined, color: isIncomplete ? 'var(--on-error-container)' : undefined }}>
            {completenessLabel}
          </span>
        )}
      </div>

      {/* Exam info row */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8, fontSize: 12, color: 'var(--on-surface-variant)' }}>
        {item.examDate && (
          <span style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            <MaterialIcon name="event" size={13} />
            考试日期 <time dateTime={item.examDate}>{item.examDate}</time>
          </span>
        )}
        {session && (
          <span style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            <MaterialIcon name={session.isSynthetic ? 'info' : 'verified'} size={13} />
            {session.isSynthetic ? '模拟场次' : '考试场次'}：{session.label}
            {session.isSynthetic && (
              <span style={{ fontSize: 10, opacity: 0.6 }} title="该场次为平台参考信息，不代表 IELTS 官方统计">(参考)</span>
            )}
          </span>
        )}
        {item.examMode && item.examMode !== 'unknown' && (
          <span>{ExamModeLabels[item.examMode as ExamMode]}</span>
        )}
        {item.examRegion && (
          <span>{item.examRegion}</span>
        )}
      </div>

      <p className="ui-label">
        {sourceUrl ? <a href={sourceUrl} target="_blank" rel="noreferrer">{item.sourceName || '来源资料'}</a> : item.sourceName}
        {item.sourceDate && <> · 分享日期 <time dateTime={item.sourceDate}>{item.sourceDate}</time></>}
        {indexedAt && <> · 收录日期 <time dateTime={indexedAt}>{indexedAt}</time></>}
      </p>
      {occurrences.length > 0 && (
        <details>
          <summary>{occurrences.length} 条考试出现记录</summary>
          <ul>{occurrences.map((occurrence, index) => (
            <li key={index}>
              {occurrence.examDate ? <time dateTime={occurrence.examDate}>{occurrence.examDate}</time>
                : occurrence.examYear ? `${occurrence.examYear} 年` : '考试日期待核查'}
              {[occurrence.examCountry, occurrence.examRegion, occurrence.examCity,
                occurrence.examSession !== 'unknown' && ExamSessionLabels[occurrence.examSession],
                occurrence.examMode !== 'unknown' && ExamModeLabels[occurrence.examMode]].filter(Boolean).map((part) => ` · ${part}`)}
              <ul>{occurrence.sources.map((source, sourceIndex) => {
                const url = safeSourceUrl(source.sourceUrl)
                const label = PastPaperSourceTypeLabels[source.sourceType]
                return <li key={sourceIndex}>
                  {url ? <a href={url} target="_blank" rel="noreferrer">{label}</a> : label}
                  {source.sourceDate && <> · 分享日期 <time dateTime={source.sourceDate}>{source.sourceDate}</time></>}
                </li>
              })}</ul>
            </li>
          ))}</ul>
        </details>
      )}

      <h3 className="ui-title-md" style={{ marginBottom: 6, lineHeight: 1.4 }}>{item.title || '未命名题目'}</h3>
      <p className="ui-body-md" style={{ marginBottom: 8, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
        {item.summary || '暂无摘要'}
      </p>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {item.primaryTopic && (
            <span className="ui-label">{PastPaperTopicLabels[item.primaryTopic] ?? item.primaryTopic}</span>
          )}
          {!item.primaryTopic && item.topics?.slice(0, 2).map((t) => (
            <span key={t} className="ui-label">{PastPaperTopicLabels[t] ?? t}</span>
          ))}
          {item.difficulty && (
            <span className="ui-label">{item.difficulty === 'easy' ? '简单' : item.difficulty === 'hard' ? '困难' : '中等'}</span>
          )}
        </div>
        {canPractice ? (
          <a className="ui-primary-button" href={`/write/${item.taskType === 'task2' ? 'task2' : 'task1'}?pastPaper=${item.id}`} style={{ fontSize: 13, padding: '6px 14px' }}>
            开始练习
          </a>
        ) : (
          <span className="ui-label" style={{ color: 'var(--on-surface-variant)' }}>题目不完整</span>
        )}
      </div>
    </GlassPanel>
  )
}
