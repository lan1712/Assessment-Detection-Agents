import type { UserRole } from '../../app/navigation.ts'

export type AuthUser = { id: string; username: string; displayName: string; role: UserRole; studentCode?: string; email?: string }
export type AuthSession = { accessToken: string; user: AuthUser; expiresAt?: number }
export type AuthMode = 'api' | 'mock'
export type AuthResponse<T> = { success: true; data: T }
export type AuthRegistrationRequest = { username: string; password: string; display_name: string; student_code: string }

export type AuthMeResponse = {
  id: string
  username: string
  display_name: string
  student_code?: string | null
  email?: string | null
  role: string
}

export type AuthTokenResponse = {
  access_token: string
  token_type: 'Bearer'
  expires_in?: number
}
