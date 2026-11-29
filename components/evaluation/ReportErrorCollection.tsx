'use client'

import { Button } from '@/components/ui/controls'
import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import { Icon } from '@/components/app-ui'
import { notebookFetcher, notebookJson, notebookRequest } from '@/lib/error-notebook-client'
import type { ErrorCollectionStatus } from '@/lib/error-notebook-types'
import styles from './ReportErrorCollection.module.css'

const endpoint = '/api/study-plan/errors/extract'

export function ReportErrorCollection({ recordId, userId }: { recordId: string; userId: string }) {
  const query = new URLSearchParams({ writingRecordId: recordId })
  const { data, error, mutate } = useSWR<ErrorCollectionStatus>([
    `${endpoint}?${query}`, userId
  ], notebookFetcher, { shouldRetryOnError: false })
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const inFlight = useRef(false)
  const status = data?.status

  useEffect(() => {
    if (status !== 'pending') return
    const check = window.setTimeout(() => { void mutate().catch(() => {}) }, 1200)
    return () => window.clearTimeout(check)
  }, [recordId, status, mutate])

  async function collect() {
    if (inFlight.current) return
    inFlight.current = true
    setSaving(true)
    setFailed(false)
    try {
      const { total } = await notebookRequest<{ total: number }>(endpoint, notebookJson('POST', { writingRecordId: recordId }))
      await mutate({ status: total > 0 ? 'collected' : 'empty', total }, { revalidate: false })
    } catch {
      setFailed(true)
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  const failedCollection = failed || status === 'failed'
  const hasResult = status === 'collected' || status === 'empty'
  const label = saving ? '正在收录…'
    : data?.status === 'collected' ? `已收录 ${data.total} 条错题`
    : status === 'empty' ? '本篇暂无可收录错题'
    : failedCollection ? '收录失败'
    : error ? '无法读取收录状态'
    : status === 'pending' ? '尚未收录' : '正在读取收录状态…'

  return (
    <div className={styles.collection}>
      <span className={styles.label} role="status">{label}</span>
      {status === 'collected' && (
        <a className="ds-button ds-button--secondary" href={`/study-plan/errors?record=${encodeURIComponent(recordId)}`}>
          <Icon name="bookmarks" size={18} />
          查看本篇错题
        </a>
      )}
      {!hasResult && (saving || status === 'pending' || failedCollection) && (
        <Button variant="secondary" type="button" onClick={collect} disabled={saving}>
          <Icon name="bookmark_add" size={18} />
          {saving ? '请稍候' : failedCollection ? '重试收录' : '收录到错题本'}
        </Button>
      )}
      {!data && error && (
        <Button variant="secondary" type="button" onClick={() => void mutate()}>重试读取</Button>
      )}
    </div>
  )
}
