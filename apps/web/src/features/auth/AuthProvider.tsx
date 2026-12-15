import { createContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ApiError } from '../../shared/api/errors.ts'
import { onSessionExpired } from '../../shared/api/client.ts'
import { loginWithApi, logoutWithApi, registerWithApi } from './auth.api.ts'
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

  useEffect(() => {
    if (mode !== 'api' || !session?.accessToken) return
    return onSessionExpired(session.accessToken, () => {
      setSession(null)
      setStatusMessage(null)
      setError('Your session has expired. Please sign in again.')
    })
  }, [session])

  async function runAuth(action: () => Promise<AuthSession>) {
    setLoading(true)
    setError(null)
    setStatusMessage(null)
    try {
      setSession(await action())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to sign in. Please try again.')
      throw cause
    } finally {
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
      const accessToken = session?.accessToken
      setError(null)
      setStatusMessage(null)
      if (mode === 'api' && accessToken) {
        setLoading(true)
        try {
          await logoutWithApi(accessToken)
        } catch (cause) {
          if (cause instanceof ApiError && cause.status === 401) return
          setError('Local session cleared, but the server could not confirm token revocation.')
        } finally {
          setLoading(false)
          setSession(null)
        }
        return
      }
      setSession(null)
    },
    clearError: () => setError(null),
    clearStatus: () => setStatusMessage(null),
  }), [session, loading, error, statusMessage])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
