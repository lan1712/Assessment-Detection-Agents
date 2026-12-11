import type { AuthSession, AuthUser } from '../../features/auth/auth.types.ts'
import type { UserRole } from '../../app/navigation.ts'

const demoProfiles: Record<UserRole, Omit<AuthUser, 'username'> & { username: string }> = {
  student: { id: 'mock-student-01', username: 'student.demo', displayName: 'Student Demo', role: 'student' },
  lecturer: { id: 'mock-lecturer-01', username: 'lecturer.demo', displayName: 'Lecturer Demo', role: 'lecturer' },
}

export async function loginWithMock(username: string, password: string, role: UserRole): Promise<AuthSession> {
  await new Promise((resolve) => setTimeout(resolve, 250))
  if (!username.trim() || !password) throw new Error('Enter a username and password to continue.')
  return { accessToken: 'mock-session-token', user: { ...demoProfiles[role], username: username.trim() } }
}

export async function registerWithMock(name: string, username: string, password: string, role: UserRole): Promise<AuthSession> {
  await new Promise((resolve) => setTimeout(resolve, 250))
  if (!name.trim() || !username.trim() || !password) throw new Error('Complete all required fields.')
  return { accessToken: 'mock-session-token', user: { id: `mock-${role}-new`, username: username.trim(), displayName: name.trim(), role } }
}
