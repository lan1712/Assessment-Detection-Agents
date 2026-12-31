import { apiRequest, beginLogout, cancelLogout } from '../../shared/api/client.ts'
import type { AuthMeResponse, AuthRegistrationRequest, AuthResponse, AuthSession, AuthTokenResponse, AuthUser } from './auth.types.ts'

function mapAuthUser(response: AuthMeResponse): AuthUser {
  if (!response?.id || !response.username || typeof response.role !== 'string') throw new Error('Invalid account profile.')
  const normalizedRole = response.role.toLowerCase()
  if (normalizedRole !== 'student' && normalizedRole !== 'lecturer') throw new Error(`Unsupported account role: ${response.role}`)
  const studentCode = normalizedRole === 'student' && typeof response.student_code === 'string' && response.student_code.trim()
  const email = typeof response.email === 'string' && response.email.trim()
  return {
    id: response.id, username: response.username, displayName: response.display_name || response.username,
    role: normalizedRole, ...(studentCode && { studentCode }), ...(email && { email }),
  }
}

// Serialize cookie changes even when several tabs reload together.
let queue = Promise.resolve()
function authLock<T>(action: () => Promise<T>): Promise<T> {
  const result = queue.then(async () => typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request('codentity-auth-session', action) : action())
  queue = result.then(() => {}, () => {})
  return result
}

export function loginWithApi(username: string, password: string) {
  return authLock(() => login(username, password))
}

async function login(username: string, password: string): Promise<AuthSession> {
  const tokenResponse = await apiRequest<AuthResponse<AuthTokenResponse>>('/api/v1/auth/login', { method: 'POST', credentials: 'same-origin', signal: AbortSignal.timeout(15000), body: { username, password } })
  const accessToken = tokenResponse?.data?.access_token
  if (!tokenResponse?.success || typeof accessToken !== 'string' || !accessToken.trim()) throw new Error('Login response did not include an access token.')
  const profile = await apiRequest<AuthResponse<AuthMeResponse>>('/api/v1/auth/me', { token: accessToken, credentials: 'same-origin', signal: AbortSignal.timeout(15000) })
  if (!profile?.success) throw new Error('Invalid account profile.')
  return { accessToken, user: mapAuthUser(profile.data), ...expiry(tokenResponse.data) }
}

function expiry(data: AuthTokenResponse) {
  return data.expires_in && data.expires_in > 0 ? { expiresAt: Date.now() + data.expires_in * 1000 } : {}
}

let rotation: Promise<AuthSession> | undefined

export async function refreshSession(current: Pick<AuthUser, 'id' | 'role'>): Promise<AuthSession> {
  rotation ??= authLock(rotateCookie).finally(() => { rotation = undefined })
  const next = await rotation
  if (next.user.id !== current.id || next.user.role !== current.role) throw new Error('Account changed. Please sign in again.')
  return next
}

async function rotateCookie(): Promise<AuthSession> {
  const response = await apiRequest<AuthResponse<AuthTokenResponse & { user: AuthMeResponse }>>('/api/v1/auth/refresh', {
    method: 'POST', headers: { 'X-Auth-Request': '1' }, credentials: 'same-origin', signal: AbortSignal.timeout(15000),
  })
  if (!response?.success || !response.data?.access_token?.trim()) throw new Error('Session renewal failed.')
  const user = mapAuthUser(response.data.user)
  return { accessToken: response.data.access_token, user, ...expiry(response.data) }
}

export async function registerWithApi(input: AuthRegistrationRequest): Promise<AuthUser> {
  const response = await apiRequest<AuthResponse<AuthMeResponse>>('/api/v1/auth/register', { method: 'POST', body: input })
  if (!response?.success) throw new Error('Registration response was invalid.')
  return mapAuthUser(response.data)
}

export async function logoutWithApi(accessToken: string): Promise<void> {
  const token = await beginLogout(accessToken)
  try {
    const response = await authLock(() => apiRequest<AuthResponse<{ logged_out: boolean }>>('/api/v1/auth/logout', {
      method: 'POST', token, headers: { 'X-Auth-Request': '1' }, credentials: 'same-origin', signal: AbortSignal.timeout(15000),
    }))
    if (!response?.success || response.data?.logged_out !== true) throw new Error('Logout could not be confirmed by the server.')
  } catch (cause) {
    cancelLogout(accessToken)
    throw cause
  }
}
