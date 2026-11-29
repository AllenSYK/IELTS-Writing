'use client'

import { useCallback, useId, useSyncExternalStore, type RefObject } from 'react'
import { CenteredDialog } from '@/components/ui/CenteredDialog'
import { AnchoredPopover } from '@/components/ui/AnchoredPopover'
import { Button, IconButton } from '@/components/ui/controls'
import { X } from 'lucide-react'
import styles from './report.module.css'
import { Icon } from '@/components/app-ui'
import { isResolvedAnnotation } from '@/lib/essay-annotations'
import {
  EssayAnnotationCriterionLabels,
  EssayAnnotationLabels,
  type EssayAnnotation
} from '@/lib/writing-records'

const SeverityLabels = {
  low: '轻微',
  medium: '主要',
  high: '系统性'
} as const

type AnnotationActions = {
  practiceHref: string
  acceptedIds: Set<string>
  ignoredIds: Set<string>
  canUndo: boolean
  onAccept: (annotation: EssayAnnotation) => void
  onIgnore: (annotation: EssayAnnotation) => void
  onUndo: () => void
  onResetAll: () => void
  onAcceptAllRequest: () => void
}

const desktop = '(min-width: 721px)'
function subscribeToWidth(notify: () => void) {
  const query = window.matchMedia(desktop)
  query.addEventListener('change', notify)
  return () => query.removeEventListener('change', notify)
}
const isDesktop = () => window.matchMedia(desktop).matches
const isMobileOnServer = () => false

export function AnnotationDialog({ annotation, anchorRef, overlapIds, annotations, originalEssay, actions, onClose, onSelect }: {
  annotation: EssayAnnotation | null
  anchorRef: RefObject<HTMLButtonElement | null>
  overlapIds: string[]
  annotations: EssayAnnotation[]
  originalEssay: string
  actions?: AnnotationActions
  onClose: () => void
  onSelect: (annotationId: string) => void
}) {
  const dialogId = useId()
  const wide = useSyncExternalStore(subscribeToWidth, isDesktop, isMobileOnServer)
  const annotationId = annotation?.id
  const getAnchor = useCallback(() => {
    const trigger = anchorRef.current
    if (!trigger || !annotationId) return null
    if (trigger.dataset.annotationIds?.split(' ').includes(annotationId)) return trigger
    return trigger.closest('.annotated-essay')?.querySelector<HTMLButtonElement>(
      `[data-annotation-ids~="${CSS.escape(annotationId)}"]`
    ) ?? trigger
  }, [anchorRef, annotationId])
  if (!annotation) return null

  const currentIndex = Math.max(0, annotations.findIndex((item) => item.id === annotation.id))
  const accepted = actions?.acceptedIds.has(annotation.id)
  const ignored = actions?.ignoredIds.has(annotation.id)
  const unresolved = !isResolvedAnnotation(annotation, originalEssay)
  const canAccept = Boolean((annotation.replacement || annotation.action === 'delete') && !accepted && !ignored && !unresolved)
  const overlaps = overlapIds
    .map((id) => annotations.find((item) => item.id === id)).filter((item) => item !== undefined)

  function move(delta: number) {
    if (annotations.length === 0) return
    const nextIndex = (currentIndex + delta + annotations.length) % annotations.length
    onSelect(annotations[nextIndex].id)
  }

  const pagination = annotations.length > 1 && (
    <div className="annotation-dialog-actions">
      <Button variant="secondary" onClick={() => move(-1)}>
        <Icon name="arrow_back" size={16} />上一个
      </Button>
      <Button variant="secondary" onClick={() => move(1)}>
        下一个<Icon name="arrow_forward" size={16} />
      </Button>
    </div>
  )
  const description = `第 ${currentIndex + 1} / ${annotations.length} 个问题`
  const content = <>
      {overlaps.length > 1 && (
        <div aria-label="同一位置的问题">
          {overlaps.map((item, index) => (
            <Button key={item.id} variant="quiet" aria-pressed={item.id === annotation.id}
              onClick={() => onSelect(item.id)}>{index + 1} · {EssayAnnotationLabels[item.category]}</Button>
          ))}
        </div>
      )}
      <dl className="annotation-detail-list">
        <div>
          <dt>原文片段</dt>
          <dd className="original">{annotation.originalText}</dd>
        </div>
        <div>
          <dt>问题类型</dt>
          <dd>{EssayAnnotationLabels[annotation.category]}</dd>
        </div>
        <div>
          <dt>问题说明</dt>
          <dd>{annotation.explanationZh}</dd>
        </div>
        <div>
          <dt>建议修改</dt>
          <dd className="replacement">{annotation.action === 'delete' ? '删除该片段' : annotation.replacement || annotation.suggestion}</dd>
        </div>
        <div>
          <dt>影响维度</dt>
          <dd>{EssayAnnotationCriterionLabels[annotation.scoreCriterion]}</dd>
        </div>
        <div>
          <dt>严重程度</dt>
          <dd>{SeverityLabels[annotation.severity]}</dd>
        </div>
        {annotation.skillId && <div><dt>知识点</dt><dd>{EssayAnnotationLabels[annotation.category]}</dd></div>}
        {annotation.uncertainty && <div><dt>判断依据的限制</dt><dd>{annotation.uncertainty}</dd></div>}
      </dl>

      {actions && <>
      <div className="annotation-action-grid">
        <Button variant="primary" type="button" onClick={() => actions.onAccept(annotation)} disabled={!canAccept}>
          <Icon name={accepted ? 'check_circle' : 'done'} size={17} />
          {accepted ? '已应用' : '应用修改'}
        </Button>
        <Button variant="secondary" type="button" onClick={() => actions.onIgnore(annotation)} disabled={ignored || accepted}>
          <Icon name="visibility_off" size={17} />
          {ignored ? '已忽略' : '忽略'}
        </Button>
        <a className="ds-button ds-button--secondary" href={actions.practiceHref}>错题专项</a>
        <Button variant="secondary" type="button" onClick={actions.onUndo} disabled={!actions.canUndo}>
          <Icon name="undo" size={17} />
          撤销
        </Button>
        <Button variant="secondary" type="button" onClick={actions.onResetAll} disabled={!actions.canUndo}>
          <Icon name="restart_alt" size={17} />
          重置全部
        </Button>
      </div>

      <button className="annotation-accept-all" type="button" onClick={actions.onAcceptAllRequest}>
        <Icon name="done_all" size={17} />
        接受当前筛选下的全部可替换建议
      </button>
      </>}
  </>

  if (wide) {
    return <AnchoredPopover id={dialogId} role="dialog" aria-labelledby={`${dialogId}-title`}
      getAnchor={getAnchor} onDismiss={onClose} focusOnOpen className={styles.annotationPopover}>
      <header className="centered-dialog-header">
        <div><h2 className="ui-title-md" id={`${dialogId}-title`}>原文批注</h2><p>{description}</p></div>
        <IconButton label="关闭" data-popover-initial="" onClick={() => {
          onClose()
          getAnchor()?.focus({ preventScroll: true })
        }}><X size={18} aria-hidden="true" /></IconButton>
      </header>
      <div className="centered-dialog-body">{content}</div>
      {pagination}
    </AnchoredPopover>
  }

  return <CenteredDialog id={dialogId} open variant="detail" title="原文批注" description={description}
    triggerRef={anchorRef} bodyClassName="annotation-dialog-body" onClose={onClose} footer={pagination}>
    {content}
  </CenteredDialog>
}
