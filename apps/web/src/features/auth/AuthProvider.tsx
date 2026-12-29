import { useLanguage } from '../../i18n/LanguageProvider.tsx'
import { createContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { forgetTab, rememberTab, restoreTab } from './tabSession.ts'
import { workspaceMode, type V2Client } from '../../app/workspace.ts'
import { createV2Client } from '../../shared/api/v2/client.ts'
import { ApiError } from '../../shared/api/errors.ts'
import { onSessionExpired } from '../../shared/api/client.ts'
import { loginWithApi, logoutWithApi, refreshSession, registerWithApi } from './auth.api.ts'
import { loginWithMock, registerWithMock } from '../../mocks/handlers/auth.ts'
import type { AuthMode, AuthSession, AuthUser } from './auth.types.ts'
import type { UserRole } from '../../app/navigation.ts'

type AuthContextValue = {
  workspace: ReturnType<typeof workspaceMode>
  v2: V2Client | null
  mode: AuthMode
  user: AuthUser | null
  accessToken: string | null
  loading: boolean
  error: string | null
  statusMessage: string | null
  signIn: (username: string, password: string, mockRole: UserRole) => Promise<void>
  registerDemo: (name: string, username: string, password: string, role: UserRole, studentCode: string) => Promise<void>
  signOut: () => Promise<boolean>
  clearError: () => void
  clearStatus: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

const mode: AuthMode = import.meta.env.VITE_AUTH_MODE === 'mock' ? 'mock' : 'api'

const workspace = workspaceMode(mode, import.meta.env)

export function AuthProvider({ children }: { children: ReactNode }) {
  const { ui } = useLanguage()
  const [session, setSession] = useState<AuthSession | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [restoring, setRestoring] = useState(true)

  const [restoreAttempt, setRestoreAttempt] = useState(0)
  const [restoreFailed, setRestoreFailed] = useState(false)

  useEffect(() => {
    let active = true
    // StrictMode replays effects. Only the surviving mount may rotate the cookie.
    queueMicrotask(async () => {
      if (!active) return
      try {
        const restored = await restoreTab(mode)
        if (active) setSession(restored)
      } catch (cause) {
        if (!active) return
        const temporary = cause instanceof TypeError || cause instanceof DOMException ||
          (cause instanceof ApiError && (cause.status >= 500 || cause.status === 429))
        if (temporary) setRestoreFailed(true)
        else forgetTab()
        setError(temporary ? 'Could not restore your session. Reload to retry or sign in again.' : 'Your session has expired. Please sign in again.')
      } finally {
        if (active) setRestoring(false)
      }
    })
    return () => { active = false }
  }, [restoreAttempt])

  useLayoutEffect(() => {
    if (mode !== 'api' || !session?.accessToken) return
    return onSessionExpired(session.accessToken, () => {
      forgetTab()
      setSession(null)
      setStatusMessage(null)
      setError('Your session has expired. Please sign in again.')
    }, () => refreshSession(session.user), session.expiresAt)
  }, [session])

  async function runAuth(action: () => Promise<AuthSession>) {
    setLoading(true)
    setError(null)
    setStatusMessage(null)
    try {
      const next = await action()
      rememberTab(mode, next.user)
      setSession(next)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to sign in. Please try again.')
      throw cause
    } finally {
      setLoading(false)
    }
  }

  const v2 = useMemo(() => workspace === 'v2' && session ? createV2Client(session.accessToken) : null, [session])
  useLayoutEffect(() => v2?.cancelReads, [v2])
  const value = useMemo<AuthContextValue>(() => ({
    mode, workspace, v2,
    user: session?.user ?? null,
    accessToken: session?.accessToken ?? null,
    loading,
    error,
    statusMessage,
    signIn: (username, password, mockRole) => runAuth(() => mode === 'api' ? loginWithApi(username, password) : loginWithMock(username, password, mockRole)),
    registerDemo: async (name, username, password, role, studentCode) => {
      if (mode === 'mock') return runAuth(() => registerWithMock(name, username, password, role))
      setLoading(true)
      setError(null)
      setStatusMessage(null)
      try {
        await registerWithApi({ username, password, display_name: name, student_code: studentCode })
        setStatusMessage('Account created. Sign in with your new account.')
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Unable to register. Please try again.')
        throw cause
      } finally {
        setLoading(false)
      }
    },
    signOut: async () => {
      const accessToken = session?.accessToken
      setError(null)
      setStatusMessage(null)
      if (mode === 'api' && accessToken) {
        setLoading(true)
        try {
          await logoutWithApi(accessToken)
        } catch (cause) {
          if (!(cause instanceof ApiError && cause.status === 401)) {
            setError('Could not confirm logout. Your session is still open. Please try logging out again.')
            return false
          }
        } finally {
          setLoading(false)
        }
      }
      forgetTab()
      setSession(null)
      return true
    },
    clearError: () => setError(null),
    clearStatus: () => setStatusMessage(null),
  }), [session, loading, error, statusMessage, v2])

  if (restoring) return <p role="status">{ui('Checking your session…')}</p>
  if (restoreFailed) return <main role="alert">{ui('Could not restore your session.')} <button type="button" onClick={() => {
    setError(null)
    setRestoring(true)
    setRestoreFailed(false)
    setRestoreAttempt(n => n + 1)
  }}>{ui('Try again')}</button></main>
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
