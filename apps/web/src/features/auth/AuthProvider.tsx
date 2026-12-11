import { createContext, useMemo, useState, type ReactNode } from 'react'
import { loginWithApi } from './auth.api.ts'
import { loginWithMock, registerWithMock } from '../../mocks/handlers/auth.ts'
import type { AuthMode, AuthSession, AuthUser } from './auth.types.ts'
import type { UserRole } from '../../app/navigation.ts'

type AuthContextValue = {
  mode: AuthMode
  user: AuthUser | null
  accessToken: string | null
  loading: boolean
  error: string | null
  signIn: (username: string, password: string, mockRole: UserRole) => Promise<void>
  registerDemo: (name: string, username: string, password: string, role: UserRole) => Promise<void>
  signOut: () => void
  clearError: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

const mode: AuthMode = import.meta.env.VITE_AUTH_MODE === 'api' ? 'api' : 'mock'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function runAuth(action: () => Promise<AuthSession>) {
    setLoading(true)
    setError(null)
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
    signIn: (username, password, mockRole) => runAuth(() => mode === 'api' ? loginWithApi(username, password) : loginWithMock(username, password, mockRole)),
    registerDemo: (name, username, password, role) => runAuth(() => {
      if (mode === 'api') return Promise.reject(new Error('Registration is not available in the Auth PoC. Switch to mock mode to preview this flow.'))
      return registerWithMock(name, username, password, role)
    }),
    signOut: () => { setSession(null); setError(null) },
    clearError: () => setError(null),
  }), [session, loading, error])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
