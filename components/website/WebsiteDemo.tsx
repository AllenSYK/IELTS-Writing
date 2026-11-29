'use client'

import dynamic from 'next/dynamic'
import { useId, useState } from 'react'
import { TabList } from '@/components/ui/TabList'
import { WritingTextArea } from '@/components/writing/WritingTextArea'
import type { WritingRecord } from '@/lib/writing-record-types'
import styles from '@/app/website.module.css'

const tabs = [{ value: 'writing', label: '写作界面' }, { value: 'report', label: '批改报告' }] as const
const WebsiteDemoReport = dynamic(() => import('./WebsiteDemoReport').then((module) => module.WebsiteDemoReport), {
  ssr: false, loading: () => <p role="status">正在加载批改演示…</p>
})

export function WebsiteDemo({ record }: { record: WritingRecord }) {
  const id = useId()
  const [view, setView] = useState<(typeof tabs)[number]['value']>('writing')
  const [reportViewed, setReportViewed] = useState(false)

  return <div className={styles.demo}>
    <TabList id={id} value={view} label="产品演示" options={tabs} onChange={(next) => {
      setView(next)
      if (next === 'report') setReportViewed(true)
    }} />
    <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${view}`} tabIndex={0}>
      {view === 'writing' ? <div className={styles.writing}>
        <div className={styles.prompt}>
          <p className={styles.taskLabel}>IELTS Writing Task 2</p>
          <h3 lang="en">{record.title}</h3>
          <p lang="en">{record.prompt}</p>
          <p>建议用时 40 分钟 · 至少 250 词</p>
        </div>
        <div className={styles.document}>
          <WritingTextArea value={record.essay} readOnly lang="en" aria-label="示例作文（只读）" />
          <p>{record.wordCount} 词</p>
        </div>
      </div> : null}
      {reportViewed && <div hidden={view !== 'report'}><WebsiteDemoReport record={record} /></div>}
    </div>
  </div>
}
