'use client'

import { Moon, Sun } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import styles from '@/app/website.module.css'

const THEME_STORAGE_KEY = 'ielts-public-theme'
const THEME_EVENT = 'ielts-public-theme-change'
const DARK_MEDIA = '(prefers-color-scheme: dark)'

function subscribe(callback: () => void) {
  const media = window.matchMedia(DARK_MEDIA)
  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY) return
    const next = event.newValue
    if (next === 'light' || next === 'dark') {
      document.documentElement.dataset.publicTheme = next
    } else {
      delete document.documentElement.dataset.publicTheme
    }
    callback()
  }
  media.addEventListener('change', callback)
  window.addEventListener(THEME_EVENT, callback)
  window.addEventListener('storage', onStorage)
  return () => {
    media.removeEventListener('change', callback)
    window.removeEventListener(THEME_EVENT, callback)
    window.removeEventListener('storage', onStorage)
  }
}

function isDark() {
  const theme = document.documentElement.dataset.publicTheme
  return theme === 'dark' || (theme !== 'light' && window.matchMedia(DARK_MEDIA).matches)
}

export function WebsiteTheme() {
  const dark = useSyncExternalStore(subscribe, isDark, () => false)

  function toggleTheme() {
    const next = dark ? 'light' : 'dark'
    const systemDark = window.matchMedia(DARK_MEDIA).matches
    const matchesSystem = (next === 'dark') === systemDark

    if (matchesSystem) {
      delete document.documentElement.dataset.publicTheme
    } else {
      document.documentElement.dataset.publicTheme = next
    }
    try {
      if (matchesSystem) {
        localStorage.removeItem(THEME_STORAGE_KEY)
      } else {
        localStorage.setItem(THEME_STORAGE_KEY, next)
      }
    } catch {
      // Theme still applies to the active document when storage is unavailable.
    }
    window.dispatchEvent(new Event(THEME_EVENT))
  }

  return (
    <button
      type="button"
      className={styles.themeButton}
      aria-label="深色模式"
      title={dark ? '切换至浅色模式' : '切换至深色模式'}
      aria-pressed={dark}
      onClick={toggleTheme}
    >
      {dark ? <Sun size={17} strokeWidth={1.75} aria-hidden="true" /> : <Moon size={17} strokeWidth={1.75} aria-hidden="true" />}
    </button>
  )
}
