import { ProfileProvider, ProfileTrigger } from '../features/profile/Profile.tsx'
import { TimeZoneProvider } from '../i18n/TimeZoneProvider.tsx'
import { useConfirmation } from '../shared/components/Confirmation.tsx'
import { ListNavigation } from '../shared/components/PagedResults.tsx'
import { hasIdeDrafts } from '../shared/ideStorage.ts'
import { createContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'
import { homeFor, lecturerNavigation, studentNavigation, type UserRole } from '../app/navigation.ts'
import { useAuth } from '../features/auth/useAuth.ts'
import { useTheme } from '../shared/hooks/useTheme.ts'
import { LanguagePicker, useLanguage } from '../i18n/LanguageProvider.tsx'

type LogoutWarning = { message: string; busy: boolean }
export const LeaveWarning = createContext<(warning?: LogoutWarning) => void>(() => {})

export function WorkspaceError({ code, role }: { code: 403 | 404; role: UserRole }) {
  const { ui } = useLanguage()
  return <section className="panel workspace-error">
    <p className="eyebrow">{ui('Error')} {code}</p>
    <h1>{code === 403 ? ui('Access denied') : ui('Page not found')}</h1>
    <p>{code === 403 ? ui('Your account does not have access to this page.') : ui('Check the address or return to your workspace.')}</p>
    <Link className="button button-primary" to={homeFor(role)}>{ui('Back to overview')}</Link>
  </section>
}

export function AppShell({ children }: { children: ReactNode }) {
  const { ui, t } = useLanguage()
  const navigate = useNavigate()
  const { user, signOut, mode, workspace, loading, error } = useAuth()
  const { isDark, toggleTheme } = useTheme()
  const [warning, setWarning] = useState<LogoutWarning>()
  const signingOut = useRef(false)
  const { ask, dialog } = useConfirmation(warning ?? user)
  const drawer = useRef<HTMLDialogElement>(null)
  const location = useLocation()
  useEffect(() => {
    drawer.current?.close()
    document.getElementById('main-content')?.focus({ preventScroll: true })
    if (!location.hash) window.scrollTo(0, 0)
  }, [location.pathname, location.hash])
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 761px)')
    const close = () => { if (desktop.matches) drawer.current?.close() }
    desktop.addEventListener('change', close)
    return () => desktop.removeEventListener('change', close)
  }, [])
  if (!user) return null
  const role: UserRole = user.role
  const staging = workspace === 'stage'
  const baseGroups: typeof lecturerNavigation = staging ? [{
    label: 'Staging v1.4',
    items: role === 'student'
      ? [{ to: '/student/dashboard', label: 'Bài tập', icon: '▤' }]
      : [
          { to: '/lecturer', end: true, label: 'Lớp và đề bài', icon: '▤' },
          { to: '/lecturer/gradebook', label: 'Bảng điểm', icon: '▦' },
        ],
  }] : role === 'student' ? studentNavigation : lecturerNavigation
  const showClasses = mode === 'mock' || workspace === 'v2'
  const withClasses = !showClasses ? baseGroups : baseGroups.map((group, index) =>
    index === 0 ? { ...group, items: [...group.items, {
      label: role === 'lecturer' ? 'Classrooms' : workspace === 'v2' ? 'Join class' : 'My classes', to: '/' + role + '/classes', icon: '▥',
    }, ...(role === 'lecturer' ? [{ label: 'Class deliveries', to: '/lecturer/deliveries', icon: '▧' }] : [])] } : group)

  const groups = workspace !== 'v2' ? withClasses : withClasses.map(group => ({
    ...group, items: group.items.filter(item => item.to !== '/student/join' && item.to !== '/lecturer/batch-upload'),
  }))

  async function logoutNow() {
    if (signingOut.current || loading || warning?.busy) return
    signingOut.current = true
    try {
      if (await signOut()) navigate('/login', { replace: true, state: { signedOut: true } })
    } finally {
      signingOut.current = false
    }
  }
  function handleLogout() {
    const message = warning?.message || (workspace === 'v2' && hasIdeDrafts() ? 'Logging out deletes your drafts in this tab.' : '')
    if (!message) return void logoutNow()
    ask({ title: 'Log out?', message, action: 'Log out', danger: true, accept: logoutNow })
  }

  const logout = <button className="button button-secondary logout-button" disabled={loading || warning?.busy}
    onClick={handleLogout} type="button">{t('logout')}</button>
  const navigation = <nav aria-label={ui('Main navigation')} className="sidebar-navigation">
    {groups.map(group => <section className="nav-group" key={group.label}>
      <h2>{ui(group.label)}</h2>
      {group.items.map(item => <NavLink className={({ isActive }) => 'nav-link' + (isActive ? ' is-active' : '')}
        end={item.end} key={item.to} to={item.to} onClick={() => drawer.current?.close()}>
        <span aria-hidden="true" className="nav-icon">{item.icon}</span><span>{ui(item.label)}</span>
      </NavLink>)}
    </section>)}
  </nav>
  const v2 = workspace === 'v2'
  const content = <>
      {dialog}
      <a className="skip-link button button-primary" href="#main-content">{ui('Skip to content')}</a>
      <header className="topbar">
        <button className="menu-trigger button button-ghost" aria-label={ui('Menu')} aria-haspopup="dialog" aria-controls="workspace-menu" type="button"
          onClick={() => drawer.current?.showModal()}>
          <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M3 6h18M3 12h18M3 18h18" />
          </svg>
        </button>
        <Link aria-label={ui('Codentity AI home')} className="topbar-brand" to={homeFor(role)}><span aria-hidden="true" className="brand-mark">C</span><span>Codentity AI</span></Link>
        <div className="topbar-tools">
          <span className="demo-label"><span className="demo-dot" />{mode === 'mock' ? ui('Explicit mock mode') : staging ? 'D1 · MOCK' : workspace === 'v2' ? 'API v2 · Demo' : 'Auth PoC API'}</span>
          <LanguagePicker />
          <button aria-label={t(isDark ? 'switchLight' : 'switchDark')} className="theme-toggle" onClick={toggleTheme} type="button">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              {isDark ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5" /></>
                : <path d="M20.8 13A9 9 0 0 1 11 3.2 9 9 0 1 0 20.8 13Z" />}
            </svg>
            <span className="theme-toggle-label">{t(isDark ? 'light' : 'dark')}</span>
          </button>
          {v2 ? <ProfileTrigger compact /> : logout}
        </div>
      </header>
      <dialog ref={drawer} id="workspace-menu" className="workspace-menu" aria-label={ui('Workspace menu')}>
        <div className="menu-heading"><strong>Codentity AI</strong>
          <button type="button" onClick={() => drawer.current?.close()}>{t('close')}</button></div>
        {navigation}
        <LanguagePicker />
        {error && <p role="alert">{ui(error)}</p>}
        {v2 ? <ProfileTrigger /> : <div className="menu-account"><strong>{user.displayName}</strong>{logout}</div>}
      </dialog>
      <div className="workspace-layout">
        <aside aria-label={ui(`${role} navigation`)} className="sidebar">
          <div className="sidebar-identity"><span aria-hidden="true" className="brand-mark brand-mark-large">C</span><div><strong>Codentity AI</strong><span>{ui('Every code has an identity.')}</span></div></div>
          {navigation}
          {v2 ? <ProfileTrigger /> : <div className="sidebar-profile"><span className="avatar">{role === 'student' ? 'ST' : 'LE'}</span><div><strong>{user.displayName}</strong><span>{user.username}</span></div></div>}
        </aside>
        <main className="main-content" id="main-content" tabIndex={-1}><div className="content-wrap">
          {error && <p role="alert">{ui(error)}</p>}
          <LeaveWarning.Provider value={setWarning}>
            <ListNavigation key={user.id}>{children}</ListNavigation>
          </LeaveWarning.Provider>
        </div></main>
      </div>
  </>
  return <div className="app-root" data-account={v2 ? role : undefined} data-workspace={workspace} data-theme={isDark ? 'dark' : 'light'}>
    {v2 ? <TimeZoneProvider>
      <ProfileProvider key={user.id} user={user} busy={!!(loading || warning?.busy)} error={error} logout={handleLogout}>
        {content}
      </ProfileProvider>
    </TimeZoneProvider> : content}
  </div>
}
