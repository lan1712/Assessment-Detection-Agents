import { createContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ApiError } from '../../shared/api/errors.ts'
import { configureSession } from '../../shared/api/client.ts'
import { loginWithApi, logoutWithApi, registerWithApi, restoreWithApi } from './auth.api.ts'
import { loginWithMock, registerWithMock } from '../../mocks/handlers/auth.ts'
import type { AuthMode, AuthSession, AuthUser } from './auth.types.ts'
import type { UserRole } from '../../app/navigation.ts'

type AuthContextValue = {
  mode: AuthMode
  user: AuthUser | null
  accessToken: string | null
  loading: boolean
  error: string | null
  statusMessage: string | null
  signIn: (username: string, password: string, mockRole: UserRole) => Promise<void>
  registerDemo: (name: string, username: string, password: string, role: UserRole, studentCode: string) => Promise<void>
  signOut: () => Promise<void>
  clearError: () => void
  clearStatus: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

const mode: AuthMode = import.meta.env.VITE_AUTH_MODE === 'mock' ? 'mock' : 'api'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [initializing, setInitializing] = useState(mode === 'api')
  const [restoreError, setRestoreError] = useState<string | null>(null)
  const [restoreAttempt, setRestoreAttempt] = useState(0)
  const current = useRef<AuthSession | null>(null)
  const epoch = useRef(0)
  const busy = useRef(false)
  function update(next: AuthSession | null) { current.current = next; setSession(next) }

  useEffect(() => {
    if (mode !== 'api') return
    let active = true
    const start = epoch.current
    setInitializing(true)
    setRestoreError(null)
    const unsubscribe = configureSession({
      getToken: () => current.current?.accessToken ?? null,
      busy: () => busy.current,
      async refresh() {
        const version = epoch.current
        const next = await restoreWithApi()
        if (!active || version !== epoch.current) throw new ApiError('Session changed.', 409, 'SESSION_CHANGED')
        if (current.current && current.current.user.id !== next.user.id) {
          epoch.current++; update(null)
          setError('The account changed in another tab. Please sign in again.')
          throw new ApiError('Account changed.', 409, 'SESSION_CHANGED')
        }
        update(next)
        return next.accessToken
      },
      expired() {
        if (!active) return
        epoch.current++; update(null)
        setStatusMessage(null)
        setError('Your session has expired. Please sign in again.')
      },
    })
    void restoreWithApi().then(next => {
      if (active && start === epoch.current) update(next)
    }).catch(cause => {
      if (active && !(cause instanceof ApiError && cause.status === 401)) setRestoreError('Unable to restore your session. Check the connection and try again.')
    }).finally(() => { if (active) setInitializing(false) })
    return () => { active = false; unsubscribe() }
  }, [restoreAttempt])

  async function runAuth(action: () => Promise<AuthSession>) {
    busy.current = true
    setLoading(true)
    setError(null)
    setStatusMessage(null)
    try {
      const next = await action()
      epoch.current++; update(next)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to sign in. Please try again.')
      throw cause
    } finally {
      busy.current = false
      setLoading(false)
    }
  }

  const value = useMemo<AuthContextValue>(() => ({
    mode,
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
      const accessToken = current.current?.accessToken
      epoch.current++
      busy.current = true
      setError(null)
      setStatusMessage(null)
      setLoading(true)
      try {
        if (mode === 'api') await logoutWithApi(accessToken)
        update(null)
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 401) { update(null); return }
        setError('Logout could not be confirmed. Please try again.')
        throw cause
      } finally { busy.current = false; setLoading(false) }
    },
    clearError: () => setError(null),
    clearStatus: () => setStatusMessage(null),
  }), [session, loading, error, statusMessage])

  if (initializing) return <main role="status">Restoring your session…</main>
  if (restoreError) return <main role="alert">{restoreError} <button onClick={() => setRestoreAttempt(attempt => attempt + 1)} type="button">Try again</button></main>
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
