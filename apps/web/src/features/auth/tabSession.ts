import { clearIdeStorage } from '../../shared/ideStorage.ts'
import { refreshSession } from './auth.api.ts'
import type { AuthMode, AuthSession, AuthUser } from './auth.types.ts'

const key = 'codentity.auth.tab'

export function forgetTab() {
  clearIdeStorage()
  try {
    sessionStorage.removeItem(key)
  } catch { /* Storage may be disabled. */ }
}

export function rememberTab(mode: AuthMode, user: AuthUser) {
  const { id, role, username, displayName } = user
  const marker = mode === 'api' ? { mode, id, role } : { mode, id, role, username, displayName }
  try {
    sessionStorage.setItem(key, JSON.stringify(marker))
  } catch {
    forgetTab()
  }
}

export async function restoreTab(mode: AuthMode): Promise<AuthSession | null> {
  let marker
  try {
    marker = JSON.parse(sessionStorage.getItem(key) || 'null')
  } catch {
    forgetTab()
    return null
  }
  if (marker?.mode !== mode) return null
  const { id, role, username, displayName } = marker
  if (typeof id !== 'string' || !id || (role !== 'student' && role !== 'lecturer')) return null
  // Only the server can authenticate this tab; never trust cached profile fields in API mode.
  if (mode === 'api') return refreshSession({ id, role })
  if (typeof username !== 'string' || typeof displayName !== 'string') return null
  return { accessToken: 'mock-session-token', user: { id, role, username, displayName } }
}
