'use client'

import dynamic from 'next/dynamic'
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowRight } from 'lucide-react'
import type { WritingRecord } from '@/lib/writing-record-types'
import styles from '@/app/website.module.css'

type StageKey = 'writing' | 'report' | 'drill' | 'plan'

const WORKBENCH_TABS: readonly { value: StageKey; label: string; hint: string }[] = [
  { value: 'writing', label: '写作界面', hint: 'Task 2 · 议论文 · 只读示例稿' },
  { value: 'report', label: '批改报告', hint: '点击四项评分卡片或原文波浪线查看详细依据' },
  { value: 'drill', label: '专项训练', hint: '来自真实技能题库 · 本地规则即时核对' },
  { value: 'plan', label: '学习规划', hint: '14 天滚动排程与 1/3/7/14/30 天复习阶梯示意' }
] as const

const WebsiteDemoReport = dynamic(
  () => import('./WebsiteDemoReport').then((module) => module.WebsiteDemoReport),
  {
    ssr: false,
    loading: () => (
      <div className={styles.demoLoading} role="status">
        正在载入真实批改报告组件…
      </div>
    )
  }
)

const WebsiteDemoDrill = dynamic(
  () => import('./WebsiteDemoDrill').then((module) => module.WebsiteDemoDrill),
  {
    ssr: false,
    loading: () => (
      <div className={styles.demoLoading} role="status">
        正在载入专项训练工作区…
      </div>
    )
  }
)

const WebsiteDemoPlan = dynamic(
  () => import('./WebsiteDemoPlan').then((module) => module.WebsiteDemoPlan),
  {
    ssr: false,
    loading: () => (
      <div className={styles.demoLoading} role="status">
        正在载入 14 天规划演示视图…
      </div>
    )
  }
)

export function WebsiteDemo({
  record
}: {
  record: WritingRecord
}) {
  const id = useId()
  const [view, setView] = useState<StageKey>('writing')
  const [visited, setVisited] = useState<Record<StageKey, boolean>>({
    writing: true,
    report: false,
    drill: false,
    plan: false
  })

  const tablistRef = useRef<HTMLDivElement>(null)
  const tabRefs = useRef<Partial<Record<StageKey, HTMLButtonElement | null>>>({})
  const [indicator, setIndicator] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false
  })

  function selectStage(next: StageKey) {
    setView(next)
    setVisited((prev) => (prev[next] ? prev : { ...prev, [next]: true }))
  }

  useLayoutEffect(() => {
    const list = tablistRef.current
    const activeTab = tabRefs.current[view]
    if (!list || !activeTab) return

    const syncIndicator = () => {
      setIndicator({
        left: activeTab.offsetLeft,
        width: activeTab.offsetWidth,
        ready: true
      })
    }

    syncIndicator()
    activeTab.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })

    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(syncIndicator)
    observer.observe(list)
    observer.observe(activeTab)
    return () => observer.disconnect()
  }, [view])

  function handleTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    const keys = WORKBENCH_TABS.map((t) => t.value)
    const index = keys.indexOf(view)
    const nextIndex =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? keys.length - 1
          : event.key === 'ArrowRight'
            ? (index + 1) % keys.length
            : (index - 1 + keys.length) % keys.length
    const next = keys[nextIndex]
    event.preventDefault()
    selectStage(next)
    tabRefs.current[next]?.focus()
  }

  const currentMeta = WORKBENCH_TABS.find((t) => t.value === view) ?? WORKBENCH_TABS[0]

  return (
    <div className={styles.workbench}>
      <div className={styles.workbenchBar}>
        <div className={styles.workbenchTabsScroll}>
          <div
            ref={tablistRef}
            className={styles.workbenchTablist}
            role="tablist"
            aria-label="产品演示"
            onKeyDown={handleTabKeyDown}
          >
            {indicator.ready && (
              <span
                className={styles.workbenchTabPill}
                aria-hidden="true"
                style={{
                  width: `${indicator.width}px`,
                  transform: `translate3d(${indicator.left}px, 0, 0)`
                }}
              />
            )}
            {WORKBENCH_TABS.map((tab) => {
              const selected = tab.value === view
              return (
                <button
                  key={tab.value}
                  ref={(node) => {
                    tabRefs.current[tab.value] = node
                  }}
                  id={`${id}-tab-${tab.value}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`${id}-panel-${tab.value}`}
                  tabIndex={selected ? 0 : -1}
                  className={styles.workbenchTab}
                  onClick={() => selectStage(tab.value)}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>
        </div>

        <p className={styles.workbenchHint}>{currentMeta.hint}</p>
      </div>

      <div className={styles.workbenchViewport}>
        <div
          id={`${id}-panel-writing`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-writing`}
          hidden={view !== 'writing'}
          className={styles.workbenchStagePane}
        >
          <div className={styles.writingGrid}>
            <aside className={styles.promptPane}>
              <div className={styles.promptHeaderRow}>
                <span className={styles.taskLabel} lang="en">
                  IELTS Writing Task 2
                </span>
                <span className={styles.demoTag}>固定示例稿</span>
              </div>
              <h3 className={styles.promptTitle} lang="en">
                {record.title}
              </h3>
              <p className={styles.promptText} lang="en">
                {record.prompt}
              </p>
              <dl className={styles.promptMetaList}>
                <div>
                  <dt>建议用时</dt>
                  <dd>40 分钟</dd>
                </div>
                <div>
                  <dt>字数要求</dt>
                  <dd>至少 250 词</dd>
                </div>
                <div>
                  <dt>评分标准</dt>
                  <dd>TR · CC · LR · GRA</dd>
                </div>
              </dl>
              <div className={styles.promptActionRow}>
                <button
                  type="button"
                  className={styles.workbenchPrimaryBtn}
                  onClick={() => selectStage('report')}
                >
                  <span>查看 AI 批改报告</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </button>
              </div>
            </aside>

            <div className={styles.documentPane}>
              <div className={styles.documentMetaBar}>
                <span className={styles.documentLabel}>作答正文</span>
                <span className={styles.wordCount}>{record.wordCount} 词</span>
              </div>
              <div
                className={styles.essay}
                role="region"
                tabIndex={0}
                lang="en"
                aria-label="示例作文"
              >
                {record.essay}
              </div>
            </div>
          </div>
        </div>

        {visited.report && (
          <div
            id={`${id}-panel-report`}
            role="tabpanel"
            aria-labelledby={`${id}-tab-report`}
            hidden={view !== 'report'}
            className={styles.workbenchStagePane}
          >
            <WebsiteDemoReport
              record={record}
              onNavigateDrill={() => selectStage('drill')}
            />
          </div>
        )}

        {visited.drill && (
          <div
            id={`${id}-panel-drill`}
            role="tabpanel"
            aria-labelledby={`${id}-tab-drill`}
            hidden={view !== 'drill'}
            className={styles.workbenchStagePane}
          >
            <WebsiteDemoDrill
              onNavigatePlan={() => selectStage('plan')}
            />
          </div>
        )}

        {visited.plan && (
          <div
            id={`${id}-panel-plan`}
            role="tabpanel"
            aria-labelledby={`${id}-tab-plan`}
            hidden={view !== 'plan'}
            className={styles.workbenchStagePane}
          >
            <WebsiteDemoPlan />
          </div>
        )}
      </div>
    </div>
  )
}
