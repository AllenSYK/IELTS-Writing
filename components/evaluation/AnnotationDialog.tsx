'use client'

import { useId, useLayoutEffect, type RefObject } from 'react'
import { CenteredDialog } from '@/components/ui/CenteredDialog'
import { Button } from '@/components/ui/controls'
import styles from './report.module.css'
import { MaterialIcon } from '@/components/app-ui'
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
  const annotationId = annotation?.id
  useLayoutEffect(() => {
    const trigger = anchorRef.current
    const dialog = document.getElementById(dialogId)
    if (!annotationId || !trigger || !dialog) return
    const anchor = trigger.dataset.annotationIds?.split(' ').includes(annotationId)
      ? trigger
      : trigger.closest('.annotated-essay')?.querySelector<HTMLElement>(
        `[data-annotation-ids~="${CSS.escape(annotationId)}"]`
      )
    if (!anchor) return

    const anchorName = `--annotation-${dialogId.replace(/[^a-zA-Z0-9_-]/g, '')}`
    const native = CSS.supports('position-area: block-end span-inline-end') &&
      CSS.supports('position-try-fallbacks: flip-block')
    function position() {
      if (!anchor?.isConnected || !dialog) return
      const rect = anchor.getBoundingClientRect()
      const { clientHeight: height, clientWidth: width } = document.documentElement
      const gap = 12
      const above = rect.top - 2 * gap
      const below = height - rect.bottom - 2 * gap
      const usable = width >= 721 && rect.bottom > 0 && rect.top < height && Math.max(above, below) >= 200
      dialog.removeAttribute('data-positioned')
      dialog.style.removeProperty('translate')
      dialog.style.removeProperty('max-height')
      dialog.style.removeProperty('margin')
      dialog.toggleAttribute('data-native-anchor', usable && native)
      if (!usable) return
      const blockSize = Math.min(Math.max(above, below), 480)
      dialog.style.translate = 'none'
      dialog.style.maxHeight = `${blockSize}px`
      if (native) {
        const panel = dialog.getBoundingClientRect()
        const fits = panel.top >= gap && panel.left >= gap
          && panel.bottom <= height - gap && panel.right <= width - gap
        const coversAnchor = panel.top < rect.bottom && panel.bottom > rect.top
          && panel.left < rect.right && panel.right > rect.left
        if (fits && !coversAnchor) return
        dialog.removeAttribute('data-native-anchor')
      }
      dialog.setAttribute('data-positioned', '')
      dialog.style.margin = '0'
      const flip = below < 480 && above > below
      dialog.style.setProperty('--annotation-top', `${flip ? rect.top - Math.min(dialog.offsetHeight, blockSize) - gap : rect.bottom + gap}px`)
      dialog.style.setProperty('--annotation-left', `${Math.max(gap, Math.min(rect.left, width - dialog.offsetWidth - gap))}px`)
    }
    anchor.style.setProperty('anchor-name', anchorName)
    dialog.style.setProperty('--annotation-anchor', anchorName)
    position()
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    return () => {
      anchor.style.removeProperty('anchor-name')
      dialog.removeAttribute('data-positioned')
      dialog.removeAttribute('data-native-anchor')
      dialog.style.removeProperty('translate')
      dialog.style.removeProperty('max-height')
      dialog.style.removeProperty('margin')
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
    }
  }, [anchorRef, annotationId, dialogId])

  if (!annotation) return <CenteredDialog id={dialogId} open={false} title="原文批注" onClose={onClose}><span /></CenteredDialog>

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

  return (
    <CenteredDialog
      id={dialogId}
      open
      triggerRef={anchorRef}
      title="原文批注"
      description={`第 ${currentIndex + 1} / ${annotations.length} 个问题`}
      className={`annotation-dialog ${styles.annotation}`}
      bodyClassName="annotation-dialog-body"
      onClose={onClose}
      footer={annotations.length > 1 && (
        <div className="annotation-dialog-actions">
          <button className="ui-secondary-button" type="button" onClick={() => move(-1)}>
            <MaterialIcon name="arrow_back" size={17} />
            上一个
          </button>
          <button className="ui-secondary-button" type="button" onClick={() => move(1)}>
            下一个
            <MaterialIcon name="arrow_forward" size={17} />
          </button>
        </div>
      )}
    >
      <div className="annotation-inspector-top">
        <span className={`annotation-type-chip annotation-${annotation.category}`}>
          {EssayAnnotationLabels[annotation.category]}
        </span>
        <span className={`severity-chip severity-${annotation.severity}`}>
          {SeverityLabels[annotation.severity]}
        </span>
      </div>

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
        <button className="ui-primary-button" type="button" onClick={() => actions.onAccept(annotation)} disabled={!canAccept}>
          <MaterialIcon name={accepted ? 'check_circle' : 'done'} size={17} />
          {accepted ? '已应用' : '应用修改'}
        </button>
        <button className="ui-secondary-button" type="button" onClick={() => actions.onIgnore(annotation)} disabled={ignored || accepted}>
          <MaterialIcon name="visibility_off" size={17} />
          {ignored ? '已忽略' : '忽略'}
        </button>
        <a className="ui-secondary-button" href={actions.practiceHref}>错题专项</a>
        <button className="ui-secondary-button" type="button" onClick={actions.onUndo} disabled={!actions.canUndo}>
          <MaterialIcon name="undo" size={17} />
          撤销
        </button>
        <button className="ui-secondary-button" type="button" onClick={actions.onResetAll} disabled={!actions.canUndo}>
          <MaterialIcon name="restart_alt" size={17} />
          重置全部
        </button>
      </div>

      <button className="annotation-accept-all" type="button" onClick={actions.onAcceptAllRequest}>
        <MaterialIcon name="done_all" size={17} />
        接受当前筛选下的全部可替换建议
      </button>
      </>}
    </CenteredDialog>
  )
}
