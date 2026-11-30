'use client'

import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button, IconButton } from './controls'
import { useNativeModal } from './useNativeModal'

type DialogVariant = 'confirmation' | 'standard' | 'detail' | 'form' | 'fullscreen'

type DialogProps = {
  variant?: DialogVariant
  open: boolean
  title: string
  id?: string
  description?: string
  children: ReactNode
  footer?: ReactNode
  className?: string
  bodyClassName?: string
  closeLabel?: string
  closeDisabled?: boolean
  dismissOnBackdrop?: boolean
  showClose?: boolean
  triggerRef?: React.RefObject<HTMLElement | null>
  onClose: () => void
}

export function Dialog({
  variant = 'standard', open, title, id, description, children, footer, className = '', bodyClassName = '', closeLabel = '关闭',
  closeDisabled = false, dismissOnBackdrop = true, showClose = true, triggerRef, onClose
}: DialogProps) {
  const titleId = useId()
  const descriptionId = useId()
  const { dialogRef, focusBeforeOpen, handleBackdropPress, handleBackdropRelease, resetBackdrop } = useNativeModal(open, dismissOnBackdrop)
  return (
    <dialog id={id} ref={dialogRef} className={`ds-dialog ds-dialog--${variant} ${className}`}
      aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined}
      closedby={closeDisabled ? 'none' : dismissOnBackdrop ? 'any' : 'closerequest'}
      onClose={() => {
        // The native dialog handles normal focus restoration. Safari mouse clicks may leave the trigger unfocused.
        const trigger = triggerRef?.current
        const dialog = dialogRef.current
        const focused = document.activeElement
        // The queued close event can run after the user has moved to another control.
        if (dialog?.closest('[data-workspace-controls]') && focused && focused !== document.body &&
          focused !== focusBeforeOpen.current && !dialog.contains(focused)) return
        const activeModal = document.querySelector('dialog:modal')
        if (!dialog?.open && trigger?.isConnected && (!activeModal || activeModal.contains(trigger))) {
          trigger.focus({ preventScroll: true })
        }
      }}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        if (!closeDisabled) onClose()
      }}
      onPointerDown={handleBackdropPress} onPointerCancel={resetBackdrop}
      onPointerUp={(event) => { if (handleBackdropRelease(event) && !closeDisabled) onClose() }}>
      <header className="centered-dialog-header">
        <div>
          <h2 id={titleId} className="ui-title-md">{title}</h2>
          {description && <p id={descriptionId} className="ui-body-md">{description}</p>}
        </div>
        {showClose && <IconButton label={closeLabel} disabled={closeDisabled} onClick={onClose}><X size={18} aria-hidden="true" /></IconButton>}
      </header>
      {open && children != null && <div className={`centered-dialog-body ${bodyClassName}`}>{children}</div>}
      {open && footer && <footer className="centered-dialog-footer">{footer}</footer>}
    </dialog>
  )
}

export function Drawer({ className = '', ...props }: DialogProps) {
  return <Dialog {...props} className={`ds-drawer ${className}`} />
}

type PopoverProps = {
  label: string
  children: ReactNode
  menu?: boolean
}

export function Popover({ label, children, menu = false }: PopoverProps) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const firstKey = useRef('ArrowDown')
  const [open, setOpen] = useState(false)

  useLayoutEffect(() => {
    if (!open || !panel.current || !trigger.current) return
    const node = panel.current
    const button = trigger.current
    const native = typeof node.showPopover === 'function'
    if (native) node.showPopover()

    function position() {
      const gap = 8
      const anchor = button.getBoundingClientRect()
      const width = document.documentElement.clientWidth
      const height = document.documentElement.clientHeight
      const below = height - anchor.bottom - gap * 2
      const above = anchor.top - gap * 2
      const flip = below < node.scrollHeight && above > below
      node.style.maxHeight = `${Math.max(0, flip ? above : below)}px`
      node.style.left = `${Math.max(gap, Math.min(anchor.left, width - node.offsetWidth - gap))}px`
      node.style.top = `${flip ? anchor.top - node.offsetHeight - gap : anchor.bottom + gap}px`
    }

    const onToggle = () => {
      if (!node.matches(':popover-open')) {
        if (node.contains(document.activeElement) || document.activeElement === document.body) button.focus({ preventScroll: true })
        setOpen(false)
      }
    }
    function outside(event: PointerEvent) {
      if (!event.composedPath().includes(node) && !event.composedPath().includes(button)) setOpen(false)
    }
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
        button.focus({ preventScroll: true })
      }
    }

    position()
    if (menu) {
      const items = node.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])')
      items[firstKey.current === 'ArrowUp' ? items.length - 1 : 0]?.focus({ preventScroll: true })
    }
    node.addEventListener('toggle', onToggle)
    if (!native) {
      document.addEventListener('pointerdown', outside)
      document.addEventListener('keydown', escape)
    }
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    return () => {
      node.removeEventListener('toggle', onToggle)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
      if (native && node.matches(':popover-open')) node.hidePopover()
    }
  }, [open, menu])

  function menuKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (!menu) return
    if (event.key === 'Tab') {
      setOpen(false)
      trigger.current?.focus({ preventScroll: true })
      return
    }
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'))
    if (items.length === 0) return
    const index = items.indexOf(document.activeElement as HTMLElement)
    const destinations: Record<string, number> = {
      ArrowDown: (index + 1) % items.length, ArrowUp: (index - 1 + items.length) % items.length,
      Home: 0, End: items.length - 1
    }
    const next = destinations[event.key]
    if (next !== undefined) {
      event.preventDefault()
      items[next]?.focus({ preventScroll: true })
    }
  }

  return (
    <>
      <Button ref={trigger} variant="secondary" id={`${id}-trigger`} aria-expanded={open}
        aria-controls={id} aria-haspopup={menu ? 'menu' : undefined}
        onClick={() => { firstKey.current = 'ArrowDown'; setOpen(!open) }}
        onKeyDown={(event) => {
          if (menu && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
            event.preventDefault()
            firstKey.current = event.key
            setOpen(true)
          }
        }}>{label}</Button>
      <div ref={panel} id={id} popover="auto" hidden={!open} className="ds-popover" data-open={open}
        role={menu ? 'menu' : undefined} aria-labelledby={menu ? `${id}-trigger` : undefined}
        onKeyDown={menuKeys} onClick={(event) => {
          if (menu && event.target instanceof Element && event.target.closest('[role="menuitem"]')) {
            setOpen(false)
            trigger.current?.focus({ preventScroll: true })
          }
        }}>{open ? children : null}</div>
    </>
  )
}

export function DropdownMenu({ label, items }: {
  label: string
  items: readonly { id: string; label: string; disabled?: boolean; onSelect: () => void }[]
}) {
  return (
    <Popover label={label} menu>
      {items.map((item) => <Button key={item.id} variant="quiet" role="menuitem" tabIndex={-1} disabled={item.disabled}
        onClick={item.onSelect}>{item.label}</Button>)}
    </Popover>
  )
}

export function Tooltip({ text, children }: { text: string; children: (descriptionId: string) => ReactNode }) {
  const id = useId()
  const [dismissed, setDismissed] = useState(false)
  return (
    <span className="ds-tooltip" data-dismissed={dismissed} onKeyDown={(event) => {
      if (event.key === 'Escape') setDismissed(true)
    }} onBlur={() => setDismissed(false)} onPointerLeave={() => setDismissed(false)}>
      {children(id)}
      <span id={id} role="tooltip">{text}</span>
    </span>
  )
}
