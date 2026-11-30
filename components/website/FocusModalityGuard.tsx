'use client'

import { useEffect } from 'react'

const KEYBOARD_NAV_KEYS = new Set([
  'Tab',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'Escape'
])

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

/**
 * Tracks pointer vs keyboard interaction modality exclusively for the public homepage.
 * Prevents abrupt mouse/touch focus boxes on clicks, dialog opens, and text inputs
 * while preserving immediate, high-contrast keyboard :focus-visible indicators.
 */
export function FocusModalityGuard() {
  useEffect(() => {
    const root = document.documentElement
    const scrollContainer = document.querySelector<HTMLElement>('.app-route-root')
    const previousScrollPadding = root.style.scrollPaddingTop
    const previousContainerPadding = scrollContainer?.style.scrollPaddingTop ?? ''
    root.style.scrollPaddingTop = '88px'
    if (scrollContainer) scrollContainer.style.scrollPaddingTop = '88px'

    function onPointerDown() {
      if (root.dataset.publicModality !== 'pointer') {
        root.dataset.publicModality = 'pointer'
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === 'Tab') {
        root.dataset.publicModality = 'keyboard'
        return
      }
      if (!isEditableTarget(event.target) && (KEYBOARD_NAV_KEYS.has(event.key) || event.key === 'Enter' || event.key === ' ')) {
        root.dataset.publicModality = 'keyboard'
      }
    }

    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      delete root.dataset.publicModality
      root.style.scrollPaddingTop = previousScrollPadding
      if (scrollContainer) scrollContainer.style.scrollPaddingTop = previousContainerPadding
    }
  }, [])

  return null
}
