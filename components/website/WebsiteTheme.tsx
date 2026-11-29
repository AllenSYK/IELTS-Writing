'use client'

import { Moon, Sun } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { IconButton } from '@/components/ui/controls'

const themeEvent = 'ielts-public-theme-change'
const preference = '(prefers-color-scheme: dark)'

function subscribe(callback: () => void) {
  const media = window.matchMedia(preference)
  media.addEventListener('change', callback)
  window.addEventListener(themeEvent, callback)
  return () => {
    media.removeEventListener('change', callback)
    window.removeEventListener(themeEvent, callback)
  }
}

function isDark() {
  const theme = document.documentElement.dataset.publicTheme
  return theme === 'dark' || (theme !== 'light' && window.matchMedia(preference).matches)
}

export function WebsiteTheme() {
  const dark = useSyncExternalStore(subscribe, isDark, () => false)
  return <IconButton label="深色模式" aria-pressed={dark} onClick={() => {
    const theme = dark ? 'light' : 'dark'
    document.documentElement.dataset.publicTheme = theme
    try { localStorage.setItem('ielts-public-theme', theme) } catch {}
    window.dispatchEvent(new Event(themeEvent))
  }}>{dark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}</IconButton>
}
