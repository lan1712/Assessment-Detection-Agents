import { apiRequest } from '../../shared/api/client.ts'
import type { AuthMeResponse, AuthSession, AuthTokenResponse, AuthUser } from './auth.types.ts'

function mapAuthUser(response: AuthMeResponse): AuthUser {
  const normalizedRole = response.role.toLowerCase()
  if (normalizedRole !== 'student' && normalizedRole !== 'lecturer') {
    throw new Error(`Unsupported account role: ${response.role}`)
  }
  return {
    id: response.id,
    username: response.username,
    displayName: response.display_name ?? response.name ?? response.username,
    role: normalizedRole,
  }
}

export async function loginWithApi(username: string, password: string): Promise<AuthSession> {
  const tokenResponse = await apiRequest<AuthTokenResponse>('/api/v1/auth/login', {
    method: 'POST',
    body: { username, password },
  })
  const accessToken = tokenResponse?.access_token ?? tokenResponse?.token
  if (!accessToken) throw new Error('Login response did not include an access token.')
  const profile = await apiRequest<AuthMeResponse>('/api/v1/auth/me', { token: accessToken })
  return { accessToken, user: mapAuthUser(profile) }
}
