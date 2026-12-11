import { useState } from 'react'
import { useNavigate } from 'react-router'
import { mockLogin, previewRole, type LoginFixture } from './mockLogin.ts'
import { Panel } from '../../shared/components/Panel.tsx'
import { FeedbackState } from '../../shared/components/FeedbackState.tsx'

export function LoginPreview() {
  const [fixture, setFixture] = useState<LoginFixture>('STUDENT')
  const [error, setError] = useState('')
  const navigate = useNavigate()
  return <Panel title="Mock login" description="Choose a synthetic response to preview login.">
    <form onSubmit={async event => {
      event.preventDefault()
      setError('')
      try {
        const role = await previewRole(mockLogin(fixture))
        navigate(role === 'STUDENT' ? '/student/assignments' : '/lecturer')
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Login failed.')
      }
    }}>
      <label className="field">Fixture account<select value={fixture} onChange={event => {
        setFixture(event.target.value as LoginFixture)
        setError('')
      }}>
        <option value="STUDENT">Student</option><option value="LECTURER">Lecturer</option>
        <option value="refused">Refused login</option>
      </select></label>
      <button className="button button-primary" type="submit">Try mock login</button>
    </form>
    {error && <FeedbackState kind="error" title="Login failed" message={error} />}
  </Panel>
}
