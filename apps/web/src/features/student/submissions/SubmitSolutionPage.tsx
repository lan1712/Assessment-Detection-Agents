import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth } from '../../auth/useAuth.ts'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { getAssignment, listAssignments } from '../assignments/assignment.api.ts'
import type { StudentAssignmentDetail, StudentAssignmentSummary } from '../assignments/assignment.types.ts'

const MAX_FILE_BYTES = 256 * 1024

function sourceExtension(language: StudentAssignmentSummary['language']): string {
  return language === 'cpp' ? '.cpp' : '.py'
}

export function SubmitSolutionPage() {
  const { assignmentId } = useParams()
  const { mode, accessToken } = useAuth()
  const navigate = useNavigate()
  const [assignments, setAssignments] = useState<StudentAssignmentSummary[]>([])
  const [detail, setDetail] = useState<StudentAssignmentDetail | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [reviewed, setReviewed] = useState(false)
  const [previewSubmitted, setPreviewSubmitted] = useState(false)

  useEffect(() => {
    if (mode !== 'api' || !accessToken) {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    const load = assignmentId
      ? getAssignment(accessToken, assignmentId).then(result => { if (!cancelled) setDetail(result) })
      : listAssignments(accessToken).then(result => { if (!cancelled) setAssignments(result.assignments) })
    void load.catch(cause => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : 'Could not load assignment data.')
    }).finally(() => {
      if (!cancelled) setLoading(false)
    })
    return () => { cancelled = true }
  }, [accessToken, assignmentId, mode])

  if (mode !== 'api' || !accessToken) return <FeedbackState kind="error" title="Backend sign-in required" message="Sign in with a Student account using the backend API." />
  if (loading) return <><PageHeader eyebrow="Student workspace" title="Submit solution" /><FeedbackState kind="loading" title="Loading assignments" message="Fetching your assignment from the backend." /></>
  if (error) return <><PageHeader eyebrow="Student workspace" title="Submit solution" /><FeedbackState kind="error" title="Could not load assignment" message={error} action={{ label: 'Try again', onClick: () => navigate('/student/submit') }} /></>

  if (!assignmentId) {
    const available = assignments.filter(item => item.status === 'OPEN')
    return <>
      <PageHeader eyebrow="Student workspace" title="Submit solution" description="Choose an open assignment to prepare your source file." />
      <Panel title="Open assignments" description="Only assignments joined to your Student account are listed.">
        {available.length ? <div className="student-submit-list">{available.map(item => <article className="student-submit-item" key={item.id}><div><strong>{item.title}</strong><span>{item.language === 'cpp' ? 'C++' : 'Python'} · {item.deadline_at ? new Date(item.deadline_at).toLocaleString() : 'No deadline'}</span></div><Link className="button button-primary button-small" to={`/student/submit/${item.id}`}>Choose assignment <span aria-hidden="true">→</span></Link></article>)}</div> : <FeedbackState kind="empty" title="No open assignments" message="Join an assignment or check back when a joined assignment is open." />}
      </Panel>
    </>
  }

  if (!detail) return <FeedbackState kind="empty" title="Assignment not found" message="Return to your assignment list and choose an assignment you have joined." action={{ label: 'My assignments', onClick: () => navigate('/student/assignments') }} />

  const { assignment } = detail
  if (assignment.status !== 'OPEN') return <><PageHeader eyebrow="Student workspace" title="Submit your solution" description={assignment.title} /><FeedbackState kind="empty" title="Submission is unavailable" message="This assignment is not open for submissions." action={{ label: 'Back to assignment', onClick: () => navigate(`/student/assignments/${assignment.id}`) }} /></>
  const extension = sourceExtension(assignment.language)
  function selectFile(candidate: File | undefined) {
    setReviewed(false)
    setPreviewSubmitted(false)
    setFileError(null)
    if (!candidate) { setFile(null); return }
    if (!candidate.name.toLowerCase().endsWith(extension)) {
      setFile(null)
      setFileError(`Choose a ${extension} source file for this assignment.`)
      return
    }
    if (candidate.size > MAX_FILE_BYTES) {
      setFile(null)
      setFileError('The source file must be 256 KiB or smaller.')
      return
    }
    setFile(candidate)
  }

  return <>
    <PageHeader eyebrow={`${assignment.language === 'cpp' ? 'C++' : 'Python'} assignment`} title="Submit your solution" description={assignment.title} />
    <div className="risk-banner risk-banner-neutral"><strong>Preview only</strong><span>Submission APIs are not available yet. This page will not upload your file or execute code.</span></div>
    <Panel title="Source file" description={`Choose one ${extension} file, up to 256 KiB.`} className="submit-panel">
      <label className={`file-drop${file ? ' has-file' : ''}`} htmlFor="source-file"><span aria-hidden="true" className="upload-icon">↑</span><strong>{file ? file.name : 'Choose a source file'}</strong><span>{file ? `${(file.size / 1024).toFixed(1)} KiB · ready for local preview` : `Select a ${extension} file from your device`}</span><input accept={extension} id="source-file" onChange={event => selectFile(event.target.files?.[0])} type="file" /></label>
      {fileError && <p className="field-error" role="alert">{fileError}</p>}
      {file && <div className="file-row"><span className="file-type">FILE</span><span>{file.name}</span><button aria-label="Remove selected file" className="icon-button" onClick={() => selectFile(undefined)} type="button">×</button></div>}
      <div className="form-actions"><button className="button button-secondary" onClick={() => navigate(`/student/assignments/${assignment.id}`)} type="button">Cancel</button><button className="button button-primary" disabled={!file} onClick={() => { setReviewed(true); setPreviewSubmitted(false) }} type="button">Review submission <span aria-hidden="true">→</span></button></div>
      {reviewed && file && <div className="student-submit-review" role="status"><strong>Review: {assignment.title}</strong><span>{file.name} · {(file.size / 1024).toFixed(1)} KiB</span><p>Confirming creates only a local preview. The source file is not sent to the backend.</p><button className="button button-primary" onClick={() => setPreviewSubmitted(true)} type="button">Confirm preview</button></div>}
      {previewSubmitted && <p className="inline-note" role="status">Local submission preview complete. Nothing was uploaded or saved.</p>}
    </Panel>
  </>
}
