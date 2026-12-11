import { useState, type ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router'
import { lecturerNavigation, studentNavigation, type UserRole } from '../app/navigation.ts'

export function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation()
  const navigate = useNavigate()
  const role: UserRole = location.pathname.startsWith('/lecturer') ? 'lecturer' : 'student'
  const [isDark, setIsDark] = useState(false)
  const groups = role === 'student' ? studentNavigation : lecturerNavigation
  const displayName = role === 'student' ? 'Student demo' : 'Lecturer demo'

  return (
    <div className="app-root" data-theme={isDark ? 'dark' : 'light'}>
      <header className="topbar">
        <a aria-label="Codentity AI home" className="topbar-brand" href="/student/assignments"><span aria-hidden="true" className="brand-mark">C</span><span>Codentity AI</span></a>
        <div className="topbar-tools">
          <NavLink to="/login" className="text-link">Mock login</NavLink>
          <span className="demo-label"><span className="demo-dot" />Demo preview</span>
          <label className="sr-only" htmlFor="role-preview">Preview role</label>
          <select className="role-select" id="role-preview" onChange={(event) => navigate(event.target.value === 'student' ? '/student/assignments' : '/lecturer')} value={role}>
            <option value="student">Student portal</option><option value="lecturer">Lecturer workspace</option>
          </select>
          <button aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'} className="theme-toggle" onClick={() => setIsDark((current) => !current)} type="button"><span aria-hidden="true">{isDark ? '☀' : '☾'}</span><span className="theme-toggle-label">{isDark ? 'Light' : 'Dark'}</span></button>
        </div>
      </header>
      <div className="workspace-layout">
        <aside aria-label={`${role} navigation`} className="sidebar">
          <div className="sidebar-identity"><span aria-hidden="true" className="brand-mark brand-mark-large">C</span><div><strong>Codentity AI</strong><span>Every code has an identity.</span></div></div>
          <nav aria-label="Main navigation" className="sidebar-navigation">
            {groups.map((group) => <section className="nav-group" key={group.label}><h2>{group.label}</h2>{group.items.map((item) => <NavLink className={({ isActive }) => `nav-link${isActive ? ' is-active' : ''}`} end={item.end} key={item.to} to={item.to}><span aria-hidden="true" className="nav-icon">{item.icon}</span><span>{item.label}</span></NavLink>)}</section>)}
          </nav>
          <div className="sidebar-profile"><span className="avatar">{role === 'student' ? 'ST' : 'LE'}</span><div><strong>{displayName}</strong><span>{role === 'student' ? 'Student portal' : 'Lecturer workspace'}</span></div></div>
        </aside>
        <main className="main-content" id="main-content"><div className="content-wrap">{children}</div></main>
      </div>
    </div>
  )
}
