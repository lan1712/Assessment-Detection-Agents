import { useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { LanguagePicker, useLanguage } from '../../../i18n/LanguageProvider.tsx'
import { useTheme } from '../../../shared/hooks/useTheme.ts'
import { useAuth } from '../useAuth.ts'
import './auth.css'

type AuthPageProps = { mode: 'login' | 'register' }

const waves = [0, 1].map(layer => <g key={layer}>
  {Array.from({ length: 46 }, (_, i) => {
    const t = i / 45
    const path = layer
      ? `M-130 ${270+t*430} C250 ${160+t*530} 330 ${970-t*210} 740 475 S1260 ${135+t*520} 1570 ${590-t*440}`
      : `M-130 ${510+t*285} C150 ${900-t*350} 330 ${60+t*450} 740 475 S1170 ${900-t*590} 1570 ${370+t*310}`
    return <path key={i} d={path} opacity={0.16 + 0.43 * Math.sin(t * Math.PI)} />
  })}
</g>)

function AuthHeader({ isDark, toggleTheme }: ReturnType<typeof useTheme>) {
  const { t } = useLanguage()
  return <header>
    <div className="guest-brand">
      <svg viewBox="0 0 36 36" aria-hidden="true">
        <rect width="36" height="36" rx="10" fill="#6952e8" />
        <path fill="white" d="M28 11L18 5.5 7 12v12l11 6.5L28 25l-5.6-3.4-4.4 2.5-5.3-3v-6.2l5.3-3 4.4 2.5z" />
        <circle cx="25.5" cy="18" r="2.1" fill="#78f0ea" />
      </svg>Codentity AI
    </div>
    <div className="guest-tools">
      <LanguagePicker />
      <button type="button" aria-label={t(isDark ? 'switchLight' : 'switchDark')} onClick={toggleTheme}>
        <svg viewBox="0 0 24 24" aria-hidden="true">{isDark
          ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" /></>
          : <path d="M21 13A9 9 0 1 1 11 3a8 8 0 0 0 10 10Z" />}</svg>
      </button>
    </div>
  </header>
}

type FieldProps = {
  name: string
  label: string
  hint: string
  autoComplete: string
  issue?: string
}

function Field({ name, label, hint, autoComplete, issue }: FieldProps) {
  const { ui } = useLanguage()
  const [visible, reveal] = useState(false)
  const secret = autoComplete.endsWith('-password')
  const id = 'guest-' + name
  return <div className="guest-field">
    <label htmlFor={id}>{ui(label)}</label>
    <div className="guest-input">
      <svg viewBox="0 0 24 24" aria-hidden="true">{secret
        ? <><rect x="4" y="10" width="16" height="11" rx="3" /><path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v2" /></>
        : <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 7 0 0 1 16 0" /></>}</svg>
      <input id={id} name={name} type={secret && !visible ? 'password' : 'text'} required
        autoComplete={autoComplete} placeholder={ui(hint)} maxLength={name === 'code' ? 64 : undefined}
        aria-invalid={!!issue} aria-describedby={issue ? id + '-error' : undefined} />
      {secret && <button type="button" aria-controls={id}
        aria-label={ui(visible ? 'Hide password' : 'Show password') + (name === 'confirmation' ? ' · ' + ui(label) : '')}
        onClick={() => reveal(!visible)}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M2 12Q12-4 22 12Q12 28 2 12Z" /><circle cx="12" cy="12" r="3" />
          {visible && <path d="M3 3l18 18" />}
        </svg>
      </button>}
    </div>
    {issue && <p id={id + '-error'} role="alert">{ui(issue)}</p>}
  </div>
}

export function AuthPage({ mode }: AuthPageProps) {
  const { isDark, toggleTheme } = useTheme()
  return <main className="guest" data-theme={isDark ? 'dark' : 'light'}>
    <svg aria-hidden="true" className="guest-waves" viewBox="0 0 1440 900" preserveAspectRatio="none">{waves}</svg>
    <AuthHeader isDark={isDark} toggleTheme={toggleTheme} />
    <AuthForm key={mode} mode={mode} />
    <footer>© 2026 Codentity AI</footer>
  </main>
}

function AuthForm({ mode }: AuthPageProps) {
  const { ui } = useLanguage()
  const { mode: authMode, workspace, signIn, registerDemo, error, statusMessage, loading, clearError, clearStatus } = useAuth()
  const register = mode === 'register'
  const mock = authMode === 'mock'
  const navigate = useNavigate()
  const { state } = useLocation()
  const pending = useRef(false)
  const [issues, setIssues] = useState<Record<string, string>>({})

  function clearMessages() {
    if (error) clearError()
    if (statusMessage) clearStatus()
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current || loading) return
    clearMessages()
    const form = event.currentTarget
    const fields = new FormData(form)
    const read = (key: string) => String(fields.get(key) ?? '')
    const invalid: Record<string, string> = {}
    for (const input of form.querySelectorAll('input')) {
      if (!input.value.trim()) invalid[input.name] = 'This field is required.'
    }
    const password = read('password')
    if (!invalid.password && password.length < (register && !mock ? 12 : 6)) {
      invalid.password = register && !mock ? 'Use at least 12 characters.' : 'Use at least 6 characters.'
    }
    if (register && !invalid.confirmation && password !== read('confirmation')) {
      invalid.confirmation = 'Passwords do not match.'
    }
    setIssues(invalid)
    const first = Object.keys(invalid)[0]
    if (first) {
      form.querySelector<HTMLInputElement>('[name="' + first + '"]')?.focus()
      return
    }
    pending.current = true
    const role = mock && read('role') === 'lecturer' ? 'lecturer' : 'student'
    try {
      if (register) {
        await registerDemo(read('name'), read('username'), password, role, read('code'))
        if (!mock && form.isConnected) navigate('/login', { replace: true, state })
      } else await signIn(read('username'), password, role)
    } catch {
      // AuthProvider exposes a safe, localized message.
    } finally {
      pending.current = false
    }
  }

  return <form noValidate onSubmit={submit} aria-busy={loading} onChange={event => {
    clearMessages()
    if (!(event.target instanceof HTMLInputElement)) return
    const key = event.target.name
    if (!issues[key] && !(key === 'password' && issues.confirmation)) return
    setIssues(previous => {
      const next = { ...previous }
      delete next[key]
      if (key === 'password') delete next.confirmation
      return next
    })
  }}>
    <div className="guest-terminal" aria-hidden="true">
      <svg viewBox="0 0 32 32"><path d="m6 8 8 8-8 8" /><path d="M17 24h9" /></svg>
    </div>
    <h1>{ui(register ? mock ? 'Create demo account' : 'Student registration' : 'Welcome back')}</h1>
    <p className="guest-intro">{ui(register
      ? mock ? 'Create a synthetic demo profile to preview registration.' : workspace === 'v2' || workspace === 'stage'
        ? 'Enter the student details issued to you.' : 'Enter your student details.'
      : 'Sign in to your Codentity AI account.')}</p>
    {error && <p role="alert">{ui(error)}</p>}
    {statusMessage && <p role="status">{ui(statusMessage)}</p>}
    {register && <Field name="name" label="Full name" hint="Enter your full name" autoComplete="name" issue={issues.name} />}
    <Field name="username" label="Username" hint="Enter your username" autoComplete="username" issue={issues.username} />
    {register && !mock && <Field name="code" label="Student code" hint="Enter your student code" autoComplete="off" issue={issues.code} />}
    <Field name="password" label="Password" hint="Enter your password"
      autoComplete={register ? 'new-password' : 'current-password'} issue={issues.password} />
    {register && <Field name="confirmation" label="Confirm password" hint="Re-enter your password"
      autoComplete="new-password" issue={issues.confirmation} />}
    {mock && <label className="guest-field">{ui('Demo workspace role')}
      <select name="role"><option value="student">{ui('Student')}</option><option value="lecturer">{ui('Lecturer')}</option></select>
    </label>}
    <button className="guest-submit" type="submit" disabled={loading}>
      {ui(loading ? 'Please wait…' : register ? mock ? 'Create demo account' : 'Create Student account' : 'Sign in')}
      {!loading && <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12h16m-6-6 6 6-6 6" /></svg>}
    </button>
    <p className="guest-switch">{ui(register ? 'Already have an account?' : 'New to Codentity AI?')}{' '}
      <Link to={register ? '/login' : '/register'} state={state} onClick={e => loading ? e.preventDefault() : clearMessages()}>
        {ui(register ? 'Sign in' : 'Create an account')}
      </Link>
    </p>
  </form>
}
