import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import type { UserRole } from '../../../app/navigation.ts'
import { useAuth } from '../useAuth.ts'
import { LanguagePicker, useLanguage } from '../../../i18n/LanguageProvider.tsx'

type AuthPageProps = { mode: 'login' | 'register' }

export function AuthPage({ mode }: AuthPageProps) {
  const { ui } = useLanguage()
  const isRegister = mode === 'register'
  const { t } = useLanguage()
  const navigate = useNavigate()
  const { mode: authMode, workspace, signIn, registerDemo, error, statusMessage, loading, clearError, clearStatus } = useAuth()
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [studentCode, setStudentCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [showPasswordError, setShowPasswordError] = useState(false)
  const [role, setRole] = useState<UserRole>('student')

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    clearError()
    clearStatus()
    if (isRegister && password !== confirmation) {
      setShowPasswordError(true)
      return
    }
    try {
      if (isRegister) {
        await registerDemo(name, username, password, role, studentCode)
        if (authMode === 'api') navigate('/login', { replace: true })
      }
      else await signIn(username, password, role)
    } catch {
      // AuthProvider exposes a safe message for the form.
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-aside" aria-label={ui('Codentity AI introduction')}>
        <a className="auth-brand" href="/login"><span className="brand-mark">C</span><span>Codentity AI</span></a>
        <div className="auth-promo">
          <span className="auth-kicker">{ui('ASSESS WITH CONFIDENCE')}</span>
          <h1>{ui('Every code has an identity.')}</h1>
          <p>{ui('A clear workspace for assignments, submissions, and thoughtful assessment.')}</p>
          <div className="auth-art" aria-hidden="true"><span className="auth-art-orbit orbit-one"/><span className="auth-art-orbit orbit-two"/><span className="auth-art-core">C</span><span className="auth-art-chip chip-one">01</span><span className="auth-art-chip chip-two">&lt;/&gt;</span><span className="auth-art-chip chip-three">✓</span></div>
          <div className="auth-aside-foot"><span className="auth-foot-line"/>{ui('A shared space for learning and evaluation')}</div>
        </div>
      </section>
      <section className="auth-main">
        <div className="auth-mobile-brand"><span className="brand-mark">C</span><span>Codentity AI</span></div>
        <div className="auth-card">
          <div className="auth-tools">
            <span className="auth-kicker">{isRegister ? ui('CREATE YOUR ACCOUNT') : ui('WELCOME BACK')}</span>
            <LanguagePicker />
          </div>
          <h2>{t(isRegister ? 'registerTitle' : 'loginTitle')}</h2>
          <p className="auth-subtitle">{workspace === 'stage'
            ? ui('Staging · Use the issued demo credentials only. Never enter real names, student IDs or personal passwords.')
            : workspace === 'v2' ? ui('TV5 · API v2. Use only synthetic accounts and data.')
            : isRegister ? authMode === 'api' ? ui('Register a Student account with the Auth PoC.') : ui('Create a synthetic demo profile to preview registration.') : ui('Enter your username and password to continue.')}</p>
          <div className="auth-demo-notice"><span aria-hidden="true">ⓘ</span><p>{workspace === 'v2' && isRegister
            ? ui('Registration is limited to preassigned demo students. Use the exact name, username, student code and password you were given. Do not enter personal details.')
            : workspace === 'v2' ? ui('Sign-in uses the configured backend. Your access token stays in memory.') : authMode === 'api' && !isRegister ? ui('Login is sent to the configured Auth PoC API. Your token stays in memory for this page session.') : isRegister && authMode === 'api' ? ui('Registration creates a Student account through the Auth PoC. Use synthetic information.') : ui('Explicit mock mode: no credentials are sent to a server and no account is saved.')}</p></div>
          {error && <div className="auth-error" role="alert">{ui(error)}</div>}
          {statusMessage && <div className="auth-success" role="status">{ui(statusMessage)}</div>}
          <form className="auth-form" onSubmit={handleSubmit}>
            {isRegister && <label className="auth-field">{ui('Full name')}<input autoComplete="name" onChange={(event) => setName(event.target.value)} placeholder={ui('e.g. Alex Nguyen')} required value={name}/></label>}
            <label className="auth-field">{ui('Username')}<input autoComplete="username" onChange={(event) => { setUsername(event.target.value); clearError() }} placeholder={ui('Enter your username')} required value={username}/></label>
            {isRegister && authMode === 'api' && <label className="auth-field">{ui('Student code')}<input autoComplete="off" maxLength={64} onChange={(event) => setStudentCode(event.target.value)} placeholder={ui('Enter your student code')} required value={studentCode}/></label>}
            <label className="auth-field">{ui('Password')}<input autoComplete={isRegister ? 'new-password' : 'current-password'} minLength={isRegister && authMode === 'api' ? 12 : 6} onChange={(event) => setPassword(event.target.value)} placeholder={ui('Enter your password')} required type="password" value={password}/></label>
            {isRegister && <label className="auth-field">{ui('Confirm password')}<input autoComplete="new-password" minLength={6} onChange={(event) => { setConfirmation(event.target.value); setShowPasswordError(false) }} placeholder={ui('Re-enter your password')} required type="password" value={confirmation}/>{showPasswordError && <span className="auth-field-error">{ui('Passwords do not match.')}</span>}</label>}
            {authMode === 'mock' && <label className="auth-field">{ui('Demo workspace role')}<select onChange={(event) => setRole(event.target.value as UserRole)} value={role}><option value="student">{ui('Student')}</option><option value="lecturer">{ui('Lecturer')}</option></select></label>}
            {!isRegister && authMode === 'mock' && <div className="auth-form-meta"><span className="auth-remember">{ui('Mock login accepts any non-empty username and password.')}</span></div>}
            <button className="auth-submit" disabled={loading} type="submit">{loading ? ui('Please wait…') : isRegister ? authMode === 'api' ? ui('Create Student account') : ui('Create demo account') : ui('Sign in')}<span aria-hidden="true">→</span></button>
          </form>
          <p className="auth-switch">{isRegister ? ui('Already have an account?') : ui('New to Codentity AI?')} <Link to={isRegister ? '/login' : '/register'}>{isRegister ? ui('Sign in') : ui('Create an account')}</Link></p>
          <p className="auth-legal">{authMode === 'api' ? ui('Reloading this tab restores your session until it expires or you log out.') : ui('Synthetic demo · session lasts for this tab')}</p>
        </div>
        <p className="auth-copyright">{ui('© 2026 Codentity AI · Assessment workspace')}</p>
      </section>
    </main>
  )
}
