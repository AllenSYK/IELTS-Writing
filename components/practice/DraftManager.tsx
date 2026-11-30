'use client'

import { Badge, Button } from '@/components/ui/controls'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from '@/components/app-ui'
import { AsyncButton, useToast } from '@/components/interaction-system'
import { CenteredDialog } from '@/components/ui/CenteredDialog'
import { useUserSession } from '@/components/auth/UserSessionProvider'
import {
  DraftErrorMessages,
  DraftLimits,
  deleteManagedDrafts,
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
        timeZone: 'Asia/Shanghai',
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })
}

function DraftCard({
  record,
  batchMode,
  selected,
  onToggleSelect,
  onContinue,
  onDelete,
  deleteDisabled
}: {
  record: DraftListItem
  batchMode: boolean
  selected: boolean
  onToggleSelect: (checked: boolean) => void
  onContinue: (record: DraftListItem) => void
  onDelete: (record: DraftListItem) => void
  deleteDisabled: boolean
}) {
  const taskLabel = record.taskType === 'task1' ? 'Task 1' : record.taskType === 'task2' ? 'Task 2' : '完整模考'
  const heading = record.title || `${taskLabel} 草稿`
  const wordCount = typeof record.wordCount === 'number' ? record.wordCount : null
  const syncNote = record.localOnly
    ? '此设备 · 待同步'
    : record.pendingSync
      ? '本地修改待同步'
      : record.sameContentAs
        ? '与较新草稿相同'
        : null

  return (
    <article className="draft-card">
      <div className="draft-card-heading">
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 0 }}>
          {batchMode ? (
            <input
              type="checkbox"
              aria-label={`选择 ${heading}`}
              checked={selected}
              onChange={(event) => onToggleSelect(event.target.checked)}
              style={{ marginTop: 4 }}
            />
          ) : null}
          <div style={{ minWidth: 0 }}>
            <h3 title={heading} style={{ margin: 0 }}>{heading}</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4, fontSize: 12.5, color: 'var(--ds-muted)' }}>
              {wordCount !== null ? <span>{wordCount} 词</span> : null}
              <span>更新于 {formatUpdatedAt(record.updatedAt)}</span>
              {syncNote ? <span>· {syncNote}</span> : null}
            </div>
          </div>
        </div>
      </div>

      {record.preview ? (
        <p className="draft-preview" title={record.preview}>
          {record.preview}
          {record.preview.length >= 90 ? '…' : ''}
        </p>
      ) : null}

      <div className="draft-card-actions">
        <Button variant="primary" type="button" onClick={() => onContinue(record)}>
          <Icon name="edit_note" size={16} />
          继续写作
        </Button>
        <button
          className="danger-link draft-delete-button"
          type="button"
          disabled={deleteDisabled}
          onClick={() => onDelete(record)}
        >
          <Icon name="delete" size={16} />
          删除
        </button>
      </div>
    </article>
  )
}

export function DraftManager({
  initialOpen = false,
  initialTab
}: {
  initialOpen?: boolean
  initialTab?: DraftTab
}) {
  const { userId } = useUserSession()
  const { pushToast } = useToast()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(initialOpen)
  const [activeTab, setActiveTab] = useState<DraftTab>(initialTab ?? 'task1')
  const userPickedTabRef = useRef(Boolean(initialTab))
  const [drafts, setDrafts] = useState<DraftListItem[]>([])
  const [quota, setQuota] = useState<DraftDeleteQuota>(emptyQuota)
  const [loading, setLoading] = useState(false)
  const [hasCloudCount, setHasCloudCount] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [pendingDelete, setPendingDelete] = useState<DraftListItem[]>([])
  const [batchMode, setBatchMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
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
        // Auto-select the first tab that actually has drafts when the user did not request a specific tab
        if (!userPickedTabRef.current && items.length > 0) {
          const currentHas = items.some((d) => d.taskType === activeTab)
          if (!currentHas) {
            const firstPopulated = tabs.find((tab) => items.some((d) => d.taskType === tab.id))
            if (firstPopulated) setActiveTab(firstPopulated.id)
          }
        }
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
  }, [userId, activeTab])

  const loadQuota = useCallback(async () => {
    if (quotaLoadedRef.current) return
    quotaLoadedRef.current = true
    const q = await fetchDraftDeleteQuota()
    setQuota(q)
    setQuotaLoaded(true)
  }, [])

  useEffect(() => {
    if (!userId) return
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

  const cloudCounts = {
    task1: drafts.filter((d) => d.taskType === 'task1' && !d.localOnly).length,
    task2: drafts.filter((d) => d.taskType === 'task2' && !d.localOnly).length,
    mock: drafts.filter((d) => d.taskType === 'mock' && !d.localOnly).length
  }
  const totalCounts = {
    task1: drafts.filter((d) => d.taskType === 'task1').length,
    task2: drafts.filter((d) => d.taskType === 'task2').length,
    mock: drafts.filter((d) => d.taskType === 'mock').length
  }
  const visibleDrafts = drafts.filter((d) => d.taskType === activeTab)
  const selectedDrafts = visibleDrafts.filter((draft) => selectedIds.includes(draft.id))
  const pendingCloudCount = pendingDelete.filter((draft) => !draft.localOnly).length

  function openDialog() {
    if (!userPickedTabRef.current && drafts.length > 0 && !drafts.some((d) => d.taskType === activeTab)) {
      const firstPopulated = tabs.find((tab) => drafts.some((d) => d.taskType === tab.id))
      if (firstPopulated) setActiveTab(firstPopulated.id)
    }
    setOpen(true)
  }

  async function continueDraft(record: DraftListItem) {
    setOpen(false)
    window.location.assign(`/write/${record.taskType}?draft=${encodeURIComponent(record.id)}${record.localOnly ? '&recover=1' : ''}`)
  }

  async function confirmDelete() {
    if (!pendingDelete.length || !userId || deleting) return
    setDeleting(true)
    try {
      const cloudIds = pendingDelete.filter((draft) => !draft.localOnly).map((draft) => draft.id)
      if (cloudIds.length) {
        const payload = await deleteManagedDrafts(userId, cloudIds)
        setQuota(payload.quota)
      }
      for (const draft of pendingDelete) {
        if (draft.localOnly) removeLocalManagedDraft(userId, draft.id)
      }
      const deletedIds = new Set(pendingDelete.map((draft) => draft.id))
      loadRequestRef.current += 1
      setLoading(false)
      setDrafts((current) => current.filter((draft) => !deletedIds.has(draft.id)))
      setSelectedIds([])
      setBatchMode(false)
      if (cloudIds.length) void loadDrafts(true)
      setPendingDelete([])
      pushToast({ kind: 'success', title: '草稿已删除' })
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
    setPendingDelete([record])
    if (!record.localOnly) void loadQuota()
  }

  return (
    <>
      <Button ref={triggerRef} variant="secondary" onClick={openDialog}>
        <Icon name="draft" size={16} />
        草稿记录<span className="sr-only"> 查看尚未完成的 Task 1、Task 2 和完整模考</span>
        <Badge aria-label={hasCloudCount ? `${drafts.length} 份草稿` : '正在读取草稿数量'}>
          {hasCloudCount || drafts.length > 0 ? drafts.length : '…'}
        </Badge>
      </Button>

      <CenteredDialog
        open={open}
        triggerRef={triggerRef}
        title="草稿记录"
        description="继续尚未完成的写作练习"
        className="draft-manager-dialog"
        bodyClassName="draft-manager-body"
        onClose={() => {
          setOpen(false)
          setBatchMode(false)
          setSelectedIds([])
        }}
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
                onClick={() => {
                  userPickedTabRef.current = true
                  setActiveTab(tab.id)
                  setSelectedIds([])
                  setBatchMode(false)
                }}
              >
                {tab.label}{hasCloudCount ? `（${totalCounts[tab.id]}/${DraftLimits[tab.id]}）` : ''}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {quotaLoaded ? <p className="draft-delete-quota" style={{ margin: 0 }}>今日可删 {quota.remaining} 次</p> : null}
            {visibleDrafts.length > 1 ? (
              <Button
                type="button"
                variant="quiet"
                onClick={() => {
                  setBatchMode((prev) => !prev)
                  setSelectedIds([])
                }}
              >
                {batchMode ? '取消批量' : '批量管理'}
              </Button>
            ) : null}
          </div>
        </div>

        {hasCloudCount && cloudCounts[activeTab] >= Math.ceil(DraftLimits[activeTab] * 0.8) ? (
          <p className="ui-body-md" role="status" style={{ margin: '0 0 12px' }}>
            {cloudCounts[activeTab] >= DraftLimits[activeTab]
              ? '此类别的云端草稿已满。清理后可继续同步，本地待同步的作文仍可从列表恢复。'
              : `此类别还可保存 ${DraftLimits[activeTab] - cloudCounts[activeTab]} 份云端草稿。`}
          </p>
        ) : null}

        {loading && !hasCloudCount ? (
          <div className="draft-dialog-state" role="status" style={{ minHeight: 0, padding: '24px 12px' }}>
            <Icon className="draft-loading-spinner" name="progress_activity" size={22} />
            正在读取草稿…
          </div>
        ) : null}

        {loadError ? (
          <div className="draft-dialog-state is-error" role="alert" style={{ minHeight: 0, padding: '24px 12px' }}>
            <p>{loadError}</p>
            <Button variant="secondary" type="button" onClick={() => { hasLoadedRef.current = false; void loadDrafts() }}>
              重新加载
            </Button>
          </div>
        ) : null}

        {!loading && !loadError && hasCloudCount && visibleDrafts.length === 0 ? (
          <div className="draft-dialog-state" style={{ minHeight: 0, padding: '28px 12px' }}>
            <Icon name="draft" size={24} />
            <p style={{ margin: 0 }}>
              目前没有 {activeTab === 'task1' ? 'Task 1' : activeTab === 'task2' ? 'Task 2' : '完整模考'} 草稿
            </p>
          </div>
        ) : null}

        {visibleDrafts.length ? (
          <div className="draft-list">
            {batchMode ? (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 13, color: 'var(--ds-muted)' }}>已选择 {selectedDrafts.length} 份草稿</span>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!selectedDrafts.length}
                  onClick={() => {
                    setPendingDelete(selectedDrafts)
                    if (selectedDrafts.some((draft) => !draft.localOnly)) void loadQuota()
                  }}
                >
                  删除已选草稿{selectedDrafts.length ? `（${selectedDrafts.length}）` : ''}
                </Button>
              </div>
            ) : null}
            {visibleDrafts.map((draft) => (
              <DraftCard
                key={draft.id}
                record={draft}
                batchMode={batchMode}
                selected={selectedIds.includes(draft.id)}
                onToggleSelect={(checked) => {
                  setSelectedIds((current) => checked ? [...current, draft.id] : current.filter((id) => id !== draft.id))
                }}
                deleteDisabled={!draft.localOnly && quota.remaining <= 0 && quotaLoaded}
                onContinue={continueDraft}
                onDelete={handleDeleteClick}
              />
            ))}
          </div>
        ) : null}
      </CenteredDialog>

      <CenteredDialog
        open={pendingDelete.length > 0}
        title={`删除 ${pendingDelete.length} 份草稿？`}
        description={pendingCloudCount ? `删除后无法恢复，将使用今日 ${pendingCloudCount} 次云端删除额度。` : '删除此设备上的草稿后无法恢复。'}
        className="draft-delete-dialog"
        onClose={() => {
          if (!deleting) setPendingDelete([])
        }}
        footer={(
          <>
            <Button variant="secondary" type="button" autoFocus disabled={deleting} onClick={() => setPendingDelete([])}>
              取消
            </Button>
            <AsyncButton
              className="danger-action-button"
              icon="delete"
              loading={deleting}
              disabled={pendingCloudCount > 0 && (!quotaLoaded || quota.remaining < pendingCloudCount)}
              onClick={() => void confirmDelete()}
            >
              确认删除
            </AsyncButton>
          </>
        )}
      >
        {pendingCloudCount > 0 && quotaLoaded ? <p className="ui-body-md">这份草稿将从所有设备移除。今日还可删除 {quota.remaining} 次。</p> : null}
      </CenteredDialog>
    </>
  )
}
