import { apiRequest } from '../../shared/api/client.ts'
import type { AuthMeResponse, AuthRegistrationRequest, AuthResponse, AuthSession, AuthTokenResponse, AuthUser } from './auth.types.ts'

function mapAuthUser(response: AuthMeResponse): AuthUser {
  if (!response?.id || !response.username || typeof response.role !== 'string') throw new Error('Invalid account profile.')
  const normalizedRole = response.role.toLowerCase()
  if (normalizedRole !== 'student' && normalizedRole !== 'lecturer') throw new Error(`Unsupported account role: ${response.role}`)
  return { id: response.id, username: response.username, displayName: response.display_name || response.username, role: normalizedRole }
}

// Cookie rotation must be serialized, including across tabs in browsers supporting Web Locks.
let authQueue: Promise<unknown> = Promise.resolve()
function authLock<T>(action: () => Promise<T>): Promise<T> {
  const run = () => typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request('codentity-auth-session', action) : action()
  const next = authQueue.then(run, run)
  authQueue = next.catch(() => {})
  return next
}
async function sessionFromToken(tokenResponse: AuthResponse<AuthTokenResponse>): Promise<AuthSession> {
  const accessToken = tokenResponse?.data?.access_token
  if (!tokenResponse?.success || typeof accessToken !== 'string' || !accessToken.trim()) throw new Error('Login response did not include an access token.')
  const profile = await apiRequest<AuthResponse<AuthMeResponse>>('/api/v1/auth/me', { token: accessToken })
  if (!profile?.success) throw new Error('Invalid account profile.')
  return { accessToken, user: mapAuthUser(profile.data) }
}

export async function loginWithApi(username: string, password: string): Promise<AuthSession> {
  return authLock(async () => sessionFromToken(await apiRequest<AuthResponse<AuthTokenResponse>>('/api/v1/auth/login', { method: 'POST', body: { username, password } })))
}

let restoreFlight: Promise<AuthSession> | null = null
export function restoreWithApi(): Promise<AuthSession> {
  if (!restoreFlight) restoreFlight = authLock(async () => sessionFromToken(await apiRequest<AuthResponse<AuthTokenResponse>>('/api/v1/auth/refresh', {
    method: 'POST', headers: { 'X-Auth-Request': '1' },
  }))).finally(() => { restoreFlight = null })
  return restoreFlight
}

export async function registerWithApi(input: AuthRegistrationRequest): Promise<AuthUser> {
  const response = await apiRequest<AuthResponse<AuthMeResponse>>('/api/v1/auth/register', { method: 'POST', body: input })
  if (!response?.success) throw new Error('Registration response was invalid.')
  return mapAuthUser(response.data)
}

export async function logoutWithApi(accessToken?: string): Promise<void> {
  await authLock(async () => {
    const response = await apiRequest<AuthResponse<{ logged_out: boolean }>>('/api/v1/auth/logout', { method: 'POST', token: accessToken, headers: { 'X-Auth-Request': '1' } })
    if (!response?.success || response.data?.logged_out !== true) throw new Error('Logout could not be confirmed by the server.')
  })
}
