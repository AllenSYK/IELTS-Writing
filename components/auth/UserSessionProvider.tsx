'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { isAuthSessionMissingError } from '@supabase/supabase-js'
import type { SessionUser } from '@/lib/auth/session-user'
import { SessionVerificationRequested } from '@/lib/api/client'
import { subscribeToBrowserRecovery } from '@/lib/browser-recovery'
import { createSupabaseBrowserClient } from '@/lib/supabase/browser'
import { clearUserEphemeralBrowserState } from '@/lib/user-storage'
import { accountDisplayName } from '@/lib/phone-auth'

type UserSessionStatus = 'loading' | 'authenticated' | 'unauthenticated'

type AuthContextValue = {
  userId: string | null
  status: UserSessionStatus
}

type UserSessionContextValue = AuthContextValue & {
  accountLabel: string | null
  refreshUser: () => Promise<string | null>
  prepareForLogout: () => void
  retryAuth: () => void
}

type UserSessionProviderProps = {
  children: ReactNode
  initialUser?: SessionUser | null
}

const AuthContext = createContext<AuthContextValue | null>(null)
const UserSessionContext = createContext<UserSessionContextValue | null>(null)

const AUTH_LOOKUP_TIMEOUT_MS = 8000

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`${label} 超时（${timeoutMs}ms）`))
    }, timeoutMs)
    promise.then(
      (value) => {
        window.clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        window.clearTimeout(timer)
        reject(error)
      }
    )
  })
}

export function UserSessionProvider({ children, initialUser = null }: UserSessionProviderProps) {
  const supabase = useMemo(() => {
    try {
      return createSupabaseBrowserClient()
    } catch {
      return null
    }
  }, [])
  const currentUserIdRef = useRef<string | null>(initialUser?.id ?? null)
  const currentStatusRef = useRef<UserSessionStatus>(initialUser ? 'authenticated' : 'loading')
  const lastKnownUserId = useRef(initialUser?.id ?? null)
  const generation = useRef(0)
  const activeLookup = useRef<Promise<string | null> | null>(null)
  const lastLookup = useRef(0)
  const [userId, setUserId] = useState<string | null>(initialUser?.id ?? null)
  const [accountLabel, setAccountLabel] = useState<string | null>(
    initialUser ? accountDisplayName(initialUser) : null
  )
  const [status, setStatus] = useState<UserSessionStatus>(initialUser ? 'authenticated' : 'loading')

  const applyUser = useCallback((user: SessionUser | null) => {
    const nextUserId = user?.id ?? null
    const nextStatus: UserSessionStatus = nextUserId ? 'authenticated' : 'unauthenticated'
    if (nextUserId) lastKnownUserId.current = nextUserId
    setAccountLabel(user ? accountDisplayName(user) : null)
    if (currentUserIdRef.current === nextUserId && currentStatusRef.current === nextStatus) return
    currentUserIdRef.current = nextUserId
    currentStatusRef.current = nextStatus
    setUserId(nextUserId)
    setStatus(nextStatus)
  }, [])

  const refreshUser = useCallback(() => {
    if (!supabase) {
      if (currentStatusRef.current === 'loading') applyUser(null)
      return Promise.resolve(currentUserIdRef.current)
    }
    if (activeLookup.current) return activeLookup.current
    const currentGeneration = generation.current
    lastLookup.current = Date.now()
    const lookup = withTimeout(supabase.auth.getUser(), AUTH_LOOKUP_TIMEOUT_MS, 'auth:getUser')
      .then(({ data, error }) => {
        if (currentGeneration !== generation.current) return
        if (!error || isAuthSessionMissingError(error) || error.status === 401) {
          applyUser(data.user ?? null)
        } else if (currentStatusRef.current === 'loading') {
          applyUser(null)
        }
      })
      .catch(() => {
        if (currentGeneration === generation.current && currentStatusRef.current === 'loading') applyUser(null)
      })
      .finally(() => {
        if (activeLookup.current === lookup) activeLookup.current = null
      })
      .then(() => currentUserIdRef.current)
    activeLookup.current = lookup
    return lookup
  }, [applyUser, supabase])

  const prepareForLogout = useCallback(() => {
    generation.current += 1
    activeLookup.current = null
    const activeUserId = lastKnownUserId.current
    lastKnownUserId.current = null
    if (activeUserId) clearUserEphemeralBrowserState(activeUserId)
    applyUser(null)
  }, [applyUser])

  const retryAuth = useCallback(() => { void refreshUser() }, [refreshUser])

  useEffect(() => {
    const subscription = supabase?.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        // Auth may revoke an expired session. Preserve scoped local drafts until explicit logout.
        generation.current += 1
        activeLookup.current = null
        applyUser(null)
      } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        generation.current += 1
        activeLookup.current = null
        applyUser(session?.user ?? null)
      }
    }).data.subscription
    void refreshUser()

    const verifySession = () => {
      if (Date.now() - lastLookup.current >= 5000) void refreshUser()
    }
    const releaseRecovery = subscribeToBrowserRecovery(verifySession)
    window.addEventListener(SessionVerificationRequested, verifySession)
    return () => {
      generation.current += 1
      activeLookup.current = null
      subscription?.unsubscribe()
      releaseRecovery()
      window.removeEventListener(SessionVerificationRequested, verifySession)
    }
  }, [applyUser, refreshUser, supabase])

  const authValue = useMemo(
    () => ({ userId, status }),
    [userId, status]
  )

  const sessionValue = useMemo(
    () => ({ userId, accountLabel, status, refreshUser, prepareForLogout, retryAuth }),
    [accountLabel, prepareForLogout, refreshUser, retryAuth, status, userId]
  )

  return (
    <AuthContext.Provider value={authValue}>
      <UserSessionContext.Provider value={sessionValue}>
        {children}
      </UserSessionContext.Provider>
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside UserSessionProvider')
  return context
}

export function useUserSession() {
  const context = useContext(UserSessionContext)
  if (!context) throw new Error('useUserSession must be used inside UserSessionProvider')
  return context
}
