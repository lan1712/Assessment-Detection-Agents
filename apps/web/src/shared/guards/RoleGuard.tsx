import { Navigate, useLocation } from 'react-router'
import type { ReactNode } from 'react'
import type { UserRole } from '../../app/navigation.ts'
import { useAuth } from '../../features/auth/useAuth.ts'

export function RoleGuard({ role, children }: { role: UserRole; children: ReactNode }) {
  const { user } = useAuth()
  const location = useLocation()
  if (!user) return <Navigate replace to="/login" />
  if (user.role !== role) return <Navigate replace to={user.role === 'student' ? '/student/assignments' : '/lecturer'} state={{ from: location.pathname }} />
  return children
}
