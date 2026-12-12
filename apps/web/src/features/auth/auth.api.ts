import { apiRequest } from '../../shared/api/client.ts'
import type { AuthMeResponse, AuthResponse, AuthSession, AuthTokenResponse, AuthUser } from './auth.types.ts'

function mapAuthUser(response: AuthMeResponse): AuthUser {
  if (!response?.id || !response.username || typeof response.role !== 'string') {
    throw new Error('Invalid account profile.')
  }
  const normalizedRole = response.role.toLowerCase()
  if (normalizedRole !== 'student' && normalizedRole !== 'lecturer') {
    throw new Error(`Unsupported account role: ${response.role}`)
  }
  return {
    id: response.id,
    username: response.username,
    displayName: response.display_name ?? response.username,
    role: normalizedRole,
  }
}

export async function loginWithApi(username: string, password: string): Promise<AuthSession> {
  const tokenResponse = await apiRequest<AuthResponse<AuthTokenResponse>>('/api/v1/auth/login', {
    method: 'POST',
    body: { username, password },
  })
  const accessToken = tokenResponse?.data?.access_token
  if (!tokenResponse?.success || typeof accessToken !== 'string' || !accessToken.trim()) {
    throw new Error('Login response did not include an access token.')
  }
  const profile = await apiRequest<AuthResponse<AuthMeResponse>>('/api/v1/auth/me', { token: accessToken })
  if (!profile?.success) throw new Error('Invalid account profile.')
  return { accessToken, user: mapAuthUser(profile.data) }
}
