export const UserStorageSeparator = ':user:'
const CurrentStoragePrefix = 'ielts-writing'
const LegacyStoragePrefix = 'aerowrite'

function legacyKeyFor(key: string) {
  return key.startsWith(CurrentStoragePrefix)
    ? `${LegacyStoragePrefix}${key.slice(CurrentStoragePrefix.length)}`
    : null
}

export function readStorageValue(storage: Storage, key: string) {
  const current = storage.getItem(key)
  if (current !== null) return current

  const legacyKey = legacyKeyFor(key)
  if (!legacyKey) return null
  const legacy = storage.getItem(legacyKey)
  if (legacy !== null) storage.setItem(key, legacy)
  return legacy
}

export function removeStorageValue(storage: Storage, key: string) {
  storage.removeItem(key)
  const legacyKey = legacyKeyFor(key)
  if (legacyKey) storage.removeItem(legacyKey)
}

export function userScopedStorageKey(baseKey: string, userId: string) {
  if (!userId.trim()) throw new Error('A valid authenticated user id is required.')
  const key = `${baseKey}${UserStorageSeparator}${userId}`
  if (typeof window !== 'undefined') {
    readStorageValue(window.localStorage, key)
    readStorageValue(window.sessionStorage, key)
  }
  return key
}

export function belongsToUserStorageKey(key: string, userId: string) {
  return key.endsWith(`${UserStorageSeparator}${userId}`)
}

const EphemeralLocalPrefixes = [
  'ielts-writing-draft-',
  'ielts-writing-timer-',
  'ielts-writing-question-cache:',
  'ielts-writing-editor-position-',
  'ielts-writing-editor-split-',
  'ielts-writing-history-filters-v1',
  'ielts-writing-analytics-range',
  'ielts-writing-result-tab-',
  'ielts-writing-study-plan-active-'
]

const EphemeralSessionPrefixes = [
  'ielts-writing-question-cache:',
  'ielts-writing-analytics-cache',
  'ielts-writing-prompt-selection-v1',
  'ielts-writing-scroll:',
  'ielts-writing-route-state-v1:'
]

function removeMatchingUserKeys(storage: Storage, userId: string, prefixes: string[]) {
  Object.keys(storage)
    .filter((key) => {
      const currentKey = key.replace(/^aerowrite/, CurrentStoragePrefix)
      return belongsToUserStorageKey(key, userId) && prefixes.some((prefix) => currentKey.startsWith(prefix))
    })
    .forEach((key) => removeStorageValue(storage, key))
}

export function clearUserEphemeralBrowserState(userId: string) {
  if (typeof window === 'undefined') return
  try { removeMatchingUserKeys(window.localStorage, userId, EphemeralLocalPrefixes) } catch {}
  try { removeMatchingUserKeys(window.sessionStorage, userId, EphemeralSessionPrefixes) } catch {}
}

export function clearUserLearningBrowserState(userId: string) {
  try {
    for (const storage of [window.localStorage, window.sessionStorage]) {
      for (const key of Object.keys(storage)) {
        if (!belongsToUserStorageKey(key, userId)) continue
        if (/writing-records-migrated|local-device-id/.test(key)) continue
        if (/^(ielts-writing|aerowrite)-(managed-draft|draft|writing-records|mistake-book|timer|analytics|question-cache|generated-prompt|result-tab|study-plan)/.test(key)) {
          removeStorageValue(storage, key)
        }
      }
    }
    return true
  } catch {
    return false
  }
}
