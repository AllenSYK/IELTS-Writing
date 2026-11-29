'use client'

import { useEffect, useId, useLayoutEffect, useRef, type ComponentPropsWithRef } from 'react'
import { createPortal } from 'react-dom'

type AnchoredPopoverProps = ComponentPropsWithRef<'div'> & {
  getAnchor: () => HTMLElement | null
  onDismiss: () => void
  focusOnOpen?: boolean
}

/** Mount while open. Native popovers handle the top layer and light dismissal. */
export function AnchoredPopover({ getAnchor, className = '', onDismiss, focusOnOpen, ...props }: AnchoredPopoverProps) {
  const ref = useRef<HTMLDivElement>(null)
  const dismiss = useRef(onDismiss)
  const id = useId()

  useLayoutEffect(() => { dismiss.current = onDismiss }, [onDismiss])

  useLayoutEffect(() => {
    const panel = ref.current
    const anchor = getAnchor()
    if (!anchor || !panel) return
    const native = typeof panel.showPopover === 'function'
    const cssAnchor = native && CSS.supports('position-area: block-end span-inline-end')
      && CSS.supports('position-try-fallbacks: flip-block')
    const anchorName = `--popover-${id.replace(/[^a-zA-Z0-9_-]/g, '')}`
    const previousAnchor = anchor.style.getPropertyValue('anchor-name')

    if (cssAnchor) {
      anchor.style.setProperty('anchor-name', anchorName)
      panel.style.setProperty('--popover-anchor', anchorName)
      panel.dataset.anchored = ''
    }
    if (native && !panel.matches(':popover-open')) (panel.showPopover as (options: { source: HTMLElement }) => void)({ source: anchor })

    function position() {
      if (!panel || !anchor) return
      const gap = 8
      const rect = anchor.getBoundingClientRect()
      const { clientWidth: width, clientHeight: height } = document.documentElement
      if (!anchor.isConnected || rect.bottom <= 0 || rect.top >= height || rect.width === 0) {
        dismiss.current()
        return
      }
      if (cssAnchor) {
        const bounds = panel.getBoundingClientRect()
        const visible = bounds.left >= gap && bounds.right <= width - gap && bounds.top >= gap && bounds.bottom <= height - gap
        const overlaps = bounds.top < rect.bottom && bounds.bottom > rect.top
          && bounds.left < rect.right && bounds.right > rect.left
        if (panel.hasAttribute('data-anchored') && visible && !overlaps) return
        panel.removeAttribute('data-anchored')
      }
      const above = Math.max(0, rect.top - gap * 2)
      const below = Math.max(0, height - rect.bottom - gap * 2)
      const flip = below < panel.scrollHeight && above > below
      const available = flip ? above : below
      panel.style.setProperty('--popover-height', `${available}px`)
      panel.style.setProperty('--popover-left', `${Math.max(gap, Math.min(rect.left, width - panel.offsetWidth - gap))}px`)
      panel.style.setProperty('--popover-top', `${flip ? rect.top - panel.offsetHeight - gap : rect.bottom + gap}px`)
    }

    const toggle = () => { if (!panel.matches(':popover-open')) dismiss.current() }
    const outside = (event: PointerEvent) => {
      const path = event.composedPath()
      if (!path.includes(panel) && !path.includes(anchor)) dismiss.current()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      if (panel.contains(document.activeElement)) anchor.focus({ preventScroll: true })
      dismiss.current()
    }
    panel.addEventListener('toggle', toggle)
    if (!native) {
      document.addEventListener('pointerdown', outside)
      document.addEventListener('keydown', escape)
    }
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    const observer = new ResizeObserver(position)
    observer.observe(panel)
    observer.observe(anchor)
    position()
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', position, true)
      window.removeEventListener('resize', position)
      panel.removeEventListener('toggle', toggle)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
      if (native && panel.matches(':popover-open')) panel.hidePopover()
      if (cssAnchor) anchor.style.setProperty('anchor-name', previousAnchor)
    }
  }, [getAnchor, id])

  useEffect(() => {
    if (focusOnOpen) ref.current?.querySelector<HTMLElement>('[data-popover-initial]')?.focus({ preventScroll: true })
  }, [focusOnOpen])

  const panel = <div {...props} ref={ref} popover="auto" className={`ds-popover ds-popover--anchored ${className}`} />
  return typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype
    ? panel
    : createPortal(panel, document.body)
}
