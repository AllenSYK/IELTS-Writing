const IDLE_MS = 60_000
const COALESCE_MS = 1_000

// Lifecycle events are advisory. User actions and writes run independently.
const recoverySubscribers = new Set<() => void>()
let stopListening: (() => void) | undefined

export function subscribeToBrowserRecovery(onRecovery: () => void) {
  recoverySubscribers.add(onRecovery)
  stopListening ??= listenForBrowserRecovery()
  return () => {
    recoverySubscribers.delete(onRecovery)
    if (!recoverySubscribers.size) {
      stopListening?.()
      stopListening = undefined
    }
  }
}

function listenForBrowserRecovery() {
  let inactiveAt: number | undefined
  let lastRecovery = -Infinity

  function rememberInactive() {
    inactiveAt ??= Date.now()
  }

  function recover() {
    if (document.visibilityState === 'hidden' || !navigator.onLine) return
    const now = Date.now()
    if (now - lastRecovery < COALESCE_MS) return
    lastRecovery = now
    for (const subscriber of recoverySubscribers) subscriber()
  }

  function resumeAfterIdle() {
    if (document.visibilityState === 'hidden' || !navigator.onLine) return
    const wasIdle = inactiveAt !== undefined && Date.now() - inactiveAt >= IDLE_MS
    inactiveAt = undefined
    if (wasIdle) recover()
  }

  function visibilityChanged() {
    if (document.visibilityState === 'hidden') rememberInactive()
    else resumeAfterIdle()
  }

  function pageShown(event: PageTransitionEvent) {
    if (event.persisted) recover()
    resumeAfterIdle()
  }

  if (document.visibilityState === 'hidden') rememberInactive()
  document.addEventListener('visibilitychange', visibilityChanged)
  window.addEventListener('blur', rememberInactive)
  window.addEventListener('focus', resumeAfterIdle)
  window.addEventListener('pageshow', pageShown)
  window.addEventListener('online', recover)

  return () => {
    document.removeEventListener('visibilitychange', visibilityChanged)
    window.removeEventListener('blur', rememberInactive)
    window.removeEventListener('focus', resumeAfterIdle)
    window.removeEventListener('pageshow', pageShown)
    window.removeEventListener('online', recover)
  }
}
