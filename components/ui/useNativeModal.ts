'use client'

import { useLayoutEffect, useRef, type PointerEvent } from 'react'

export function useNativeModal(open: boolean, dismissOnBackdrop: boolean) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const pointerStartedOutside = useRef(false)
  const focusBeforeOpen = useRef<Element | null>(null)

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!open || !dialog) return
    if (!dialog.open) {
      focusBeforeOpen.current = document.activeElement
      dialog.showModal()
    }
    return () => {
      pointerStartedOutside.current = false
      if (dialog.open) dialog.close()
    }
  }, [open])

  function isBackdrop(event: PointerEvent<HTMLDialogElement>) {
    const dialog = event.currentTarget
    if (!dismissOnBackdrop || 'closedBy' in dialog || event.target !== dialog) return false
    const bounds = dialog.getBoundingClientRect()
    return event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom
  }

  function handleBackdropPress(event: PointerEvent<HTMLDialogElement>) {
    pointerStartedOutside.current = event.isPrimary && event.button === 0 && isBackdrop(event)
  }

  function handleBackdropRelease(event: PointerEvent<HTMLDialogElement>) {
    const shouldDismiss = event.isPrimary && pointerStartedOutside.current && isBackdrop(event)
    pointerStartedOutside.current = false
    return shouldDismiss
  }

  return { dialogRef, focusBeforeOpen, handleBackdropPress, handleBackdropRelease, resetBackdrop: () => { pointerStartedOutside.current = false } }
}
