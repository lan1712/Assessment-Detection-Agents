import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../../auth/useAuth.ts'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { joinAssignment } from './assignment.api.ts'
import type { StudentJoinResult } from './assignment.types.ts'

export function JoinAssignmentPage() {
  const { mode, accessToken } = useAuth()
  const [code, setCode] = useState('')
  const [joining, setJoining] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<StudentJoinResult | null>(null)

  if (mode !== 'api' || !accessToken) {
    return <>
      <PageHeader eyebrow="Student workspace" title="Join an assignment" description="Enter the code shared by your lecturer." />
      <FeedbackState kind="error" title="Backend sign-in required" message="Sign in with a Student account using the backend API. This page does not simulate joining an assignment." />
    </>
  }
  const apiToken = accessToken

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setResult(null)
    if (!/^[A-Z0-9]{8}$/.test(code)) {
      setError('Enter the 8-character join code from your lecturer.')
      return
    }

    setJoining(true)
    try {
      setResult(await joinAssignment(apiToken, code))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not join the assignment. Try again.')
    } finally {
      setJoining(false)
    }
  }

  return <>
    <PageHeader eyebrow="Student workspace" title="Join an assignment" description="Enter the 8-character code shared by your lecturer." />
    <Panel title="Assignment code" description="Your Student account will be added to the assignment through the backend." className="join-panel">
      <form className="join-form" onSubmit={handleSubmit}>
        <label htmlFor="assignment-code">Join code</label>
        <input autoComplete="off" id="assignment-code" maxLength={8} onChange={event => { setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')); setError(null); setResult(null) }} placeholder="8-character code" value={code} />
        <p className="field-hint">Ask your lecturer for the code shown after opening the assignment.</p>
        {error && <p className="assignment-error" role="alert">{error}</p>}
        <button className="button button-primary" disabled={joining || code.length !== 8} type="submit">{joining ? 'Joining…' : 'Join assignment'}</button>
      </form>
      {result && <div className="join-result" role="status">
        <strong>{result.membership_created ? 'Assignment joined' : 'Already joined'}</strong>
        <span>{result.assignment.title}</span>
        <Link className="button button-secondary" to="/student/assignments">View my assignments <span aria-hidden="true">→</span></Link>
      </div>}
    </Panel>
  </>
}
