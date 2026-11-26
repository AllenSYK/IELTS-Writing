'use client'

import { useId, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { MaterialIcon } from '@/components/app-ui'
import { useNativeModal } from './useNativeModal'

type CenteredDialogProps = {
  open: boolean
  title: string
  description?: string
  children: ReactNode
  footer?: ReactNode
  className?: string
  bodyClassName?: string
  closeLabel?: string
  closeDisabled?: boolean
  onClose: () => void
}

const subscribeToClient = () => () => {}
const getClientSnapshot = () => true
const getServerSnapshot = () => false

export function CenteredDialog({
  open,
  title,
  description,
  children,
  footer,
  className = '',
  bodyClassName = '',
  closeLabel = '关闭',
  closeDisabled = false,
  onClose
}: CenteredDialogProps) {
  const titleId = useId()
  const descriptionId = useId()
  const clientReady = useSyncExternalStore(subscribeToClient, getClientSnapshot, getServerSnapshot)
  const { dialogRef, handleBackdropPress, handleBackdropRelease } = useNativeModal(open && clientReady, true)

  if (!clientReady) return null

  return createPortal(
    <dialog
      ref={dialogRef}
      className={`native-modal centered-dialog ${className}`}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      closedby={closeDisabled ? 'none' : 'any'}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        if (!closeDisabled) onClose()
      }}
      onPointerDown={handleBackdropPress}
      onPointerUp={(event) => { if (handleBackdropRelease(event) && !closeDisabled) onClose() }}
    >
      <header className="centered-dialog-header">
        <div>
          <h2 id={titleId} className="ui-title-md">{title}</h2>
          {description ? <p id={descriptionId} className="ui-body-md">{description}</p> : null}
        </div>
        <button className="ui-icon-button" type="button" aria-label={closeLabel} disabled={closeDisabled} onClick={onClose}>
          <MaterialIcon name="close" size={18} />
        </button>
      </header>
      <div className={`centered-dialog-body ${bodyClassName}`}>{open ? children : null}</div>
      {open && footer ? <footer className="centered-dialog-footer">{footer}</footer> : null}
    </dialog>,
    document.body
  )
}
