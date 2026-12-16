import type { ReactNode } from 'react'
import { Link, NavLink, useNavigate } from 'react-router'
import { lecturerNavigation, studentNavigation, type UserRole } from '../app/navigation.ts'
import { useAuth } from '../features/auth/useAuth.ts'
import { useTheme } from '../shared/hooks/useTheme.ts'

export function AppShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const { user, signOut, mode, loading, error } = useAuth()
  const { isDark, toggleTheme } = useTheme()
  if (!user) return null
  const role: UserRole = user.role
  const groups = role === 'student' ? studentNavigation : lecturerNavigation

  const handleLogout = async () => {
    try { await signOut(); navigate('/login', { replace: true }) } catch { /* Provider displays the failure and retains the session. */ }
  }

  return (
    <div className="app-root" data-theme={isDark ? 'dark' : 'light'}>
      <header className="topbar">
        <Link aria-label="Codentity AI home" className="topbar-brand" to={role === 'student' ? '/student/assignments' : '/lecturer'}><span aria-hidden="true" className="brand-mark">C</span><span>Codentity AI</span></Link>
        <div className="topbar-tools">
          <span className="demo-label"><span className="demo-dot" />{mode === 'mock' ? 'Explicit mock mode' : 'Auth PoC API'}</span>
          <button aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'} className="theme-toggle" onClick={toggleTheme} type="button"><span aria-hidden="true">{isDark ? '☀' : '◐'}</span><span className="theme-toggle-label">{isDark ? 'Light' : 'Dark'}</span></button>
          {error && <span role="alert">{error}</span>}
          <button className="button button-secondary logout-button" disabled={loading} onClick={handleLogout} type="button">Log out</button>
        </div>
      </header>
      <div className="workspace-layout">
        <aside aria-label={`${role} navigation`} className="sidebar">
          <div className="sidebar-identity"><span aria-hidden="true" className="brand-mark brand-mark-large">C</span><div><strong>Codentity AI</strong><span>Every code has an identity.</span></div></div>
          <nav aria-label="Main navigation" className="sidebar-navigation">
            {groups.map((group) => <section className="nav-group" key={group.label}><h2>{group.label}</h2>{group.items.map((item) => <NavLink className={({ isActive }) => `nav-link${isActive ? ' is-active' : ''}`} end={item.end} key={item.to} to={item.to}><span aria-hidden="true" className="nav-icon">{item.icon}</span><span>{item.label}</span></NavLink>)}</section>)}
          </nav>
          <div className="sidebar-profile"><span className="avatar">{role === 'student' ? 'ST' : 'LE'}</span><div><strong>{user.displayName}</strong><span>{user.username}</span></div></div>
        </aside>
        <main className="main-content" id="main-content"><div className="content-wrap">{children}</div></main>
      </div>
    </div>
  )
}
