'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { MaterialIcon } from '@/components/app-ui'
import { AsyncButton, useToast } from '@/components/interaction-system'
import { CenteredDialog } from '@/components/ui/CenteredDialog'
import { useUserSession } from '@/components/auth/UserSessionProvider'
import {
  DraftErrorMessages,
  DraftLimits,
  deleteManagedDraft,
  fetchDraftDeleteQuota,
  listDraftsLightweight,
  listLocalPendingDrafts,
  removeLocalManagedDraft,
  type DraftDeleteQuota,
  type DraftListItem
} from '@/lib/writing-drafts'
import type { WritingTaskType } from '@/lib/writing-records'

type DraftTab = WritingTaskType

const tabs: Array<{ id: DraftTab; label: string }> = [
  { id: 'task1', label: 'Task 1' },
  { id: 'task2', label: 'Task 2' },
  { id: 'mock', label: '完整模考' }
]

const emptyQuota: DraftDeleteQuota = {
  timezone: 'Asia/Shanghai',
  dailyLimit: 8,
  used: 0,
  remaining: 8,
  date: ''
}

function formatUpdatedAt(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '刚刚'
    : date.toLocaleString('zh-CN', {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })
}

function DraftCard({
  record,
  onContinue,
  onDelete,
  deleteDisabled
}: {
  record: DraftListItem
  onContinue: (record: DraftListItem) => void
  onDelete: (record: DraftListItem) => void
  deleteDisabled: boolean
}) {
  const taskLabel = record.taskType === 'task1' ? 'Task 1' : record.taskType === 'task2' ? 'Task 2' : '完整模考'
  const heading = record.title || `${taskLabel} 草稿`
  const wordCount = typeof record.wordCount === 'number' ? record.wordCount : null

  return (
    <article className="draft-card">
      <div className="draft-card-heading">
        <div>
          <span className="task-badge">{taskLabel}</span>
          {record.localOnly ? <span className="task-badge">此设备 · 待同步</span> : null}
          {record.sameContentAs ? <span className="task-badge">与较新草稿相同</span> : null}
          <h3 title={heading}>{heading}</h3>
          {wordCount !== null ? (
            <small className="draft-word-count">{wordCount} 词</small>
          ) : null}
        </div>
        <span className="draft-updated">
          <MaterialIcon name="schedule" size={15} />
          {formatUpdatedAt(record.updatedAt)}
        </span>
      </div>

      {record.preview ? (
        <p className="draft-preview" title={record.preview}>
          {record.preview}
          {record.preview.length >= 90 ? '…' : ''}
        </p>
      ) : null}

      <div className="draft-card-actions">
        <button className="ui-primary-button" type="button" onClick={() => onContinue(record)}>
          <MaterialIcon name="edit_note" size={17} />
          继续写作
        </button>
        <button
          className="danger-link draft-delete-button"
          type="button"
          disabled={deleteDisabled}
          onClick={() => onDelete(record)}
        >
          <MaterialIcon name="delete" size={17} />
          删除草稿
        </button>
      </div>
    </article>
  )
}

export function DraftManager({
  initialOpen = false,
  initialTab = 'task1'
}: {
  initialOpen?: boolean
  initialTab?: DraftTab
}) {
  const { userId } = useUserSession()
  const { pushToast } = useToast()
  const [open, setOpen] = useState(initialOpen)
  const [activeTab, setActiveTab] = useState<DraftTab>(initialTab)
  const [drafts, setDrafts] = useState<DraftListItem[]>([])
  const [quota, setQuota] = useState<DraftDeleteQuota>(emptyQuota)
  const [loading, setLoading] = useState(false)
  const [hasCloudCount, setHasCloudCount] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [pendingDelete, setPendingDelete] = useState<DraftListItem | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [quotaLoaded, setQuotaLoaded] = useState(false)
  const hasLoadedRef = useRef(false)
  const quotaLoadedRef = useRef(false)
  const loadRequestRef = useRef(0)

  const loadDrafts = useCallback(async (force = false) => {
    if (!userId) return
    if (hasLoadedRef.current && !force) return
    hasLoadedRef.current = true
    const requestId = ++loadRequestRef.current
    setLoading(true)
    setLoadError('')
    try {
      const items = await listDraftsLightweight(userId)
      if (requestId === loadRequestRef.current) {
        setDrafts(items)
        setHasCloudCount(true)
      }
    } catch (error) {
      if (requestId === loadRequestRef.current) {
        setLoadError(error instanceof Error ? error.message : '草稿读取失败，请稍后重试。')
        setDrafts((current) => [...listLocalPendingDrafts(userId), ...current.filter((draft) => !draft.localOnly)])
        hasLoadedRef.current = false
      }
    } finally {
      if (requestId === loadRequestRef.current) setLoading(false)
    }
  }, [userId])

  const loadQuota = useCallback(async () => {
    if (quotaLoadedRef.current) return
    quotaLoadedRef.current = true
    const q = await fetchDraftDeleteQuota()
    setQuota(q)
    setQuotaLoaded(true)
  }, [])

  useEffect(() => {
    if (!userId) return
    // Load on mount and when dialog opens
    const timer = window.setTimeout(() => {
      void loadDrafts(open)
    }, 0)
    const handlePracticeVisited = () => {
      void loadDrafts(true)
    }
    window.addEventListener('ielts-writing:practice-visited', handlePracticeVisited)
    window.addEventListener('focus', handlePracticeVisited)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('ielts-writing:practice-visited', handlePracticeVisited)
      window.removeEventListener('focus', handlePracticeVisited)
    }
  }, [loadDrafts, userId, open])

  const counts = {
    task1: drafts.filter((d) => d.taskType === 'task1' && !d.localOnly).length,
    task2: drafts.filter((d) => d.taskType === 'task2' && !d.localOnly).length,
    mock: drafts.filter((d) => d.taskType === 'mock' && !d.localOnly).length
  }
  const visibleDrafts = drafts.filter((d) => d.taskType === activeTab)

  async function continueDraft(record: DraftListItem) {
    setOpen(false)
    window.location.assign(`/write/${record.taskType}?draft=${encodeURIComponent(record.id)}${record.localOnly ? '&recover=1' : ''}`)
  }

  async function confirmDelete() {
    if (!pendingDelete || !userId || deleting) return
    setDeleting(true)
    try {
      if (pendingDelete.localOnly) {
        removeLocalManagedDraft(userId, pendingDelete.id)
      } else {
        const payload = await deleteManagedDraft(userId, pendingDelete.id)
        setQuota(payload.quota)
      }
      loadRequestRef.current += 1
      setLoading(false)
      setDrafts((current) => current.filter((d) => d.id !== pendingDelete.id))
      if (!pendingDelete.localOnly) void loadDrafts(true)
      setPendingDelete(null)
      pushToast({
        kind: 'success',
        title: '草稿已删除'
      })
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
      pushToast({
        kind: 'error',
        title: '删除失败',
        message: DraftErrorMessages[code] || (error instanceof Error ? error.message : '请稍后重试。')
      })
    } finally {
      setDeleting(false)
    }
  }

  function handleDeleteClick(record: DraftListItem) {
    setPendingDelete(record)
    if (!record.localOnly) void loadQuota()
  }

  return (
    <>
      <button className="draft-entry-button" type="button" onClick={() => setOpen(true)}>
        <span className="draft-entry-icon">
          <MaterialIcon name="draft" size={22} />
        </span>
        <span>
          <strong>草稿记录</strong>
          <small>查看尚未完成的 Task 1、Task 2 和完整模考</small>
        </span>
        {hasCloudCount || drafts.length > 0 ? <span className="draft-entry-count">{drafts.length}</span> : null}
        <MaterialIcon name="arrow_forward" size={18} />
      </button>

      <CenteredDialog
        open={open}
        title="草稿记录"
        description="继续尚未完成的写作练习"
        className="draft-manager-dialog"
        bodyClassName="draft-manager-body"
        onClose={() => setOpen(false)}
      >
        <div className="draft-dialog-toolbar">
          <div className="draft-tabs" role="tablist" aria-label="草稿分类">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                className={activeTab === tab.id ? 'is-active' : ''}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}{hasCloudCount ? `（${counts[tab.id]}/${DraftLimits[tab.id]}）` : ''}
              </button>
            ))}
          </div>
          {quotaLoaded ? <p className="draft-delete-quota">今日还可删除 {quota.remaining} 次</p> : null}
        </div>

        {hasCloudCount && counts[activeTab] >= DraftLimits[activeTab] ? (
          <p className="ui-body-md" role="status">此类别的云端草稿已满。你可以继续一份已有草稿，或删除一份后再保存新草稿。</p>
        ) : null}
        {loading && !hasCloudCount ? (
          <div className="draft-dialog-state" role="status">
            <MaterialIcon className="draft-loading-spinner" name="progress_activity" size={24} />
            正在读取草稿…
          </div>
        ) : null}
        {loadError ? (
          <div className="draft-dialog-state is-error" role="alert">
            <p>{loadError}</p>
            <button className="ui-secondary-button" type="button" onClick={() => { hasLoadedRef.current = false; void loadDrafts() }}>
              重新加载
            </button>
          </div>
        ) : null}
        {!loading && !loadError && hasCloudCount && visibleDrafts.length === 0 ? (
          <div className="draft-dialog-state">
            <MaterialIcon name="draft" size={28} />
            <p>目前没有 {activeTab === 'task1' ? 'Task 1' : activeTab === 'task2' ? 'Task 2' : '完整模考'} 草稿</p>
          </div>
        ) : null}
        {visibleDrafts.length ? (
          <div className="draft-list">
            {visibleDrafts.map((draft) => (
              <DraftCard
                key={draft.id}
                record={draft}
                deleteDisabled={!draft.localOnly && quota.remaining <= 0 && quotaLoaded}
                onContinue={continueDraft}
                onDelete={handleDeleteClick}
              />
            ))}
          </div>
        ) : null}
      </CenteredDialog>

      <CenteredDialog
        open={Boolean(pendingDelete)}
        title="删除这份草稿？"
        description={pendingDelete?.localOnly ? '删除这份设备上的本地草稿后无法恢复。' : '删除后无法恢复，且会消耗今日一次删除额度。'}
        className="draft-delete-dialog"
        onClose={() => {
          if (!deleting) setPendingDelete(null)
        }}
        footer={(
          <>
            <button className="ui-secondary-button" type="button" autoFocus disabled={deleting} onClick={() => setPendingDelete(null)}>
              取消
            </button>
            <AsyncButton
              className="danger-action-button"
              icon="delete"
              loading={deleting}
              disabled={!pendingDelete?.localOnly && (!quotaLoaded || quota.remaining <= 0)}
              onClick={() => void confirmDelete()}
            >
              确认删除
            </AsyncButton>
          </>
        )}
      >
        {!pendingDelete?.localOnly && quotaLoaded ? <p className="ui-body-md">这份草稿将从所有设备移除。今日还可删除 {quota.remaining} 次。</p> : null}
      </CenteredDialog>
    </>
  )
}
