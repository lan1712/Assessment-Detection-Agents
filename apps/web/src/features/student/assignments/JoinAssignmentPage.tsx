import { useState } from 'react'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'

export function JoinAssignmentPage() {
  const [code, setCode] = useState('')
  const [showPreview, setShowPreview] = useState(false)
  return <>
    <PageHeader eyebrow="Student workspace" title="Join an assignment" description="Enter the code shared by your lecturer." />
    <Panel title="Assignment code" description="Explicit mock · joining is not connected to an API." className="join-panel"><form className="join-form" onSubmit={(event) => { event.preventDefault(); setShowPreview(true) }}><label htmlFor="assignment-code">Join code</label><input autoComplete="off" id="assignment-code" maxLength={12} onChange={(event) => { setCode(event.target.value.toUpperCase()); setShowPreview(false) }} placeholder="For example, ABC123" value={code} /><p className="field-hint">Ask your lecturer for an assignment code.</p><button className="button button-primary" disabled={code.trim().length < 4} type="submit">Preview join</button>{showPreview && <p className="inline-note" role="status">This is a local preview. No assignment was joined.</p>}</form></Panel>
  </>
}
