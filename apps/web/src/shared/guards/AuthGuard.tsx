import { Navigate, useLocation } from 'react-router'
import type { ReactNode } from 'react'
import { useAuth } from '../../features/auth/useAuth.ts'

export function AuthGuard({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const location = useLocation()
  return user ? children : <Navigate replace state={{ from: location.pathname + location.search + location.hash }} to="/login" />
}
