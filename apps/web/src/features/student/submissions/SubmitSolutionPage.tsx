import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
import { formatDateTime, formatScore } from '../../../shared/display.ts'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ApiError } from '../../../shared/api/errors.ts'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { SourceDrop } from '../../../shared/components/SourceDrop.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { useAuth } from '../../auth/useAuth.ts'
import { getAssignment, listAllAssignments } from '../assignments/assignment.api.ts'
import type { StudentAssignmentDetail, StudentAssignmentSummary } from '../assignments/assignment.types.ts'
import { SubmittedSource } from './SubmittedSource.tsx'
import { SourcePreview, useSourcePreview } from './SourcePreview.tsx'
import { uncertainSubmissionKey, getMySubmission, refreshKnownSubmission, submitSolution } from './submission.api.ts'
import { submissionDelay, submissionStatusLabel, submissionStatusTone } from './submissionPresentation.ts'
import { SubmissionProgress } from './SubmissionProgress.tsx'
import { usePolling } from '../../../shared/usePolling.ts'
import { RefreshStatus } from '../../../shared/components/RefreshStatus.tsx'
import type { SubmissionReceipt, StudentSubmissionView } from './submission.types.ts'

import { canSubmit, remaining } from '../studentOverview.ts'

const MAX_FILE_BYTES = 256 * 1024

function submissionError(cause: unknown, fallback: string) {
  if (cause instanceof ApiError && ([403, 429, 504].includes(cause.status) ||
    ['SESSION_RENEWED', 'REFRESH_UNAVAILABLE'].includes(cause.code ?? ''))) return cause.message
  return fallback
}

function sourceExtension(language: StudentAssignmentSummary['language']): string {
  return language === 'cpp' ? '.cpp' : '.py'
}

function fileSize(bytes: number) {
  return bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KiB'
}

function acceptedView(submission: SubmissionReceipt): StudentSubmissionView {
  return { submission, processing_status: 'ACCEPTED', result: null, sandbox: null, code_metrics: null }
}

export function SubmitSolutionPage() {
  const { assignmentId } = useParams()
  return <SubmissionWorkspace key={assignmentId} assignmentId={assignmentId} />
}

function SubmissionWorkspace({ assignmentId }: { assignmentId?: string }) {
  const { ui } = useLanguage()
  const { mode, accessToken, user } = useAuth()
  const navigate = useNavigate()
  const [assignments, setAssignments] = useState<StudentAssignmentSummary[]>([])
  const [detail, setDetail] = useState<StudentAssignmentDetail | null>(null)
  const [submission, setSubmission] = useState<StudentSubmissionView | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const preview = useSourcePreview(file)
  const fileReady = typeof preview === 'string'
  const [loading, setLoading] = useState(true)
  const [statusLoading, setStatusLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitMessage, setSubmitMessage] = useState<string | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])
  const [reviewed, setReviewed] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submissionUncertain, setSubmissionUncertain] = useState(false)
  const known = mode === 'api' && !loading && !statusLoading && !submitting && !submissionUncertain
    && submission?.submission.assignment_id === assignmentId ? submission : null
  const polling = usePolling(accessToken, known?.submission.id, submissionDelay(known?.processing_status),
    signal => refreshKnownSubmission(accessToken!, assignmentId!, known!.submission.id, signal),
    next => {
      setSubmission(next)
      setStatusError(null)
    })

  useEffect(() => {
    if (mode !== 'api' || !accessToken || !user) {
      setLoading(false)
      return
    }
    let cancelled = false
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    setFile(null)
    setConfirmed(false)
    setReviewed(false)
    setFileError(null)
    setDetail(null)
    setSubmission(null)
    setAssignments([])
    setStatusError(null)
    setSubmitError(null)
    setSubmitMessage(null)
    setSubmissionUncertain(false)
    if (assignmentId) {
      const uncertaintyKey = uncertainSubmissionKey(user.id, assignmentId)
      const hadUncertainPost = sessionStorage.getItem(uncertaintyKey) === '1'
      if (hadUncertainPost) setSubmissionUncertain(true)
      setStatusLoading(true)
      void getMySubmission(accessToken, assignmentId, controller.signal).then(value => {
        if (cancelled) return
        setSubmission(value)
        if (!value && hadUncertainPost) setStatusError('No receipt is visible yet. Check again or contact your lecturer before taking further action.')
        if (value) {
          sessionStorage.removeItem(uncertaintyKey)
          setSubmissionUncertain(false)
        }
      }).catch(cause => {
        if (!cancelled) setStatusError(submissionError(cause, 'Could not check your submission status.'))
      }).finally(() => {
        if (!cancelled) setStatusLoading(false)
      })
      void getAssignment(accessToken, assignmentId, controller.signal).then(value => {
        if (!cancelled) setDetail(value)
      }).catch(() => {
        if (!cancelled) setError('Could not load assignment data.')
      }).finally(() => {
        if (!cancelled) setLoading(false)
      })
    } else {
      void listAllAssignments(accessToken, controller.signal).then(rows => {
        if (!cancelled) setAssignments(rows)
      }).catch(() => {
        if (!cancelled) setError('Could not load assignment data.')
      }).finally(() => {
        if (!cancelled) setLoading(false)
      })
    }
    return () => { cancelled = true; controller.abort() }
  }, [accessToken, assignmentId, mode, user?.id])

  async function refreshSubmission(uncertain = submissionUncertain) {
    if (!accessToken || !assignmentId || !user) return
    setStatusLoading(true)
    setStatusError(null)
    try {
      const current = await getMySubmission(accessToken, assignmentId)
      setSubmission(current)
      if (current) {
        sessionStorage.removeItem(uncertainSubmissionKey(user.id, assignmentId))
        setSubmissionUncertain(false)
        setSubmitError(null)
        setSubmitMessage('Submission confirmed by the backend.')
      } else if (uncertain) {
        setStatusError('The backend has not confirmed the submission. Do not upload the file again; contact your lecturer or support to reconcile it.')
      }
    } catch (cause) {
      setStatusError(submissionError(cause, 'Could not check your submission status.'))
    } finally {
      setStatusLoading(false)
    }
  }

  async function confirmSubmission() {
    if (!accessToken || !assignmentId || !user || !file || !fileReady || submitting || submission || submissionUncertain) return
    if (!confirmed || !reviewed || statusLoading || statusError || !detail) return
    if (!canSubmit(detail.assignment, Date.now())) { setNow(Date.now()); return }
    setSubmitting(true)
    setSubmitError(null)
    setSubmitMessage(null)
    const uncertaintyKey = uncertainSubmissionKey(user.id, assignmentId)
    try {
      if (sessionStorage.getItem(uncertaintyKey) === '1') {
        setSubmissionUncertain(true)
        setStatusError('Check the existing submission before uploading again.')
        return
      }
      sessionStorage.setItem(uncertaintyKey, '1')
      const receipt = await submitSolution(accessToken, assignmentId, file)
      if (!receipt?.id || receipt.assignment_id !== assignmentId) throw new Error('Invalid submission receipt.')
      setSubmission(acceptedView(receipt))
      setFile(null)
      setConfirmed(false)
      setReviewed(false)
      setSubmitMessage('Your file was accepted. Processing status is shown below.')
      sessionStorage.removeItem(uncertaintyKey)
      setSubmissionUncertain(false)
      try {
        setStatusLoading(true)
        const current = await getMySubmission(accessToken, assignmentId)
        if (current) setSubmission(current)
      } catch {
        setStatusError('The file was accepted, but its latest status could not be loaded. Check again shortly.')
      } finally {
        setStatusLoading(false)
      }
    } catch (cause) {
      const apiError = cause instanceof ApiError ? cause : null
      const isAmbiguous = !apiError || apiError.code === 'COMMIT_UNKNOWN' || apiError.status >= 500
      if (apiError?.code === 'DUPLICATE_SUBMISSION') {
        setSubmissionUncertain(true)
        setSubmitError('A submission already exists. Checking its current status…')
        await refreshSubmission(true)
      } else if (isAmbiguous) {
        setSubmissionUncertain(true)
        setSubmitError('The server did not confirm whether the file was saved. Checking your submission status; do not upload again until it is reconciled.')
        try {
          const current = await getMySubmission(accessToken, assignmentId)
          if (current) {
            setSubmission(current)
            sessionStorage.removeItem(uncertaintyKey)
            setSubmissionUncertain(false)
            setSubmitError(null)
            setSubmitMessage('Submission confirmed by the backend.')
          } else {
            setStatusError('No submission receipt is visible yet. Do not retry this upload; contact your lecturer or support to reconcile it.')
          }
        } catch {
          setStatusError('Could not reconcile the submission status.')
        }
      } else {
        sessionStorage.removeItem(uncertaintyKey)
        setSubmitError(submissionError(cause, 'The upload was rejected. Check your file and the submission deadline.'))
      }
    } finally {
      setSubmitting(false)
    }
  }

  if (mode !== 'api' || !accessToken || !user) return <FeedbackState kind="error" title={ui('Backend sign-in required')} message={ui('Sign in with a Student account using the backend API.')} />
  if (loading) return <><PageHeader eyebrow={ui('Student workspace')} title={ui('Submit solution')} /><FeedbackState kind="loading" title={ui('Loading assignments')} message={ui('Fetching your assignment from the backend.')} /></>
  if (error) return <><PageHeader eyebrow={ui('Student workspace')} title={ui('Submit solution')} /><FeedbackState kind="error" title={ui('Could not load assignment')} message={ui(error)} action={{ label: ui('Back to my assignments'), onClick: () => navigate('/student/assignments') }} /></>

  if (!assignmentId) {
    const available = assignments.filter(item => canSubmit(item, now))
    return <>
      <PageHeader eyebrow={ui('Student workspace')} title={ui('Submit solution')} description={ui('Choose an open assignment to submit your source file.')} />
      <Panel title={ui('Open assignments')} description={ui('Only assignments joined to your Student account are listed.')}>
        {available.length ? <div className="student-submit-list">{available.map(item => <article className="student-submit-item" key={item.id}><div><strong>{item.title}</strong><span>{item.language === 'cpp' ? 'C++' : 'Python'} · {item.deadline_at ? formatDateTime(item.deadline_at) : ui('No deadline')}</span></div><Link className="button button-primary button-small" to={`/student/submit/${item.id}`}>{ui('Choose assignment')} <span aria-hidden="true">→</span></Link></article>)}</div> : <FeedbackState kind="empty" title={ui('No open assignments')} message={ui('Join an assignment or check back when a joined assignment is open.')} />}
      </Panel>
    </>
  }

  if (!detail) return <FeedbackState kind="empty" title={ui('Assignment not found')} message={ui('Return to your assignment list and choose an assignment you have joined.')} action={{ label: ui('My assignments'), onClick: () => navigate('/student/assignments') }} />

  const { assignment } = detail
  if (!canSubmit(assignment, now) && !submitting && !submission && !statusLoading && !statusError && !submissionUncertain) return <><PageHeader eyebrow={ui('Student workspace')} title={ui('Submit your solution')} description={assignment.title} /><FeedbackState kind="empty" title={ui('Submission is unavailable')} message={ui('This assignment is not open for submissions.')} action={{ label: ui('Back to assignment'), onClick: () => navigate(`/student/assignments/${assignment.id}`) }} /></>
  const extension = sourceExtension(assignment.language)
  function selectFiles(files: File[]) {
    const [candidate] = files
    setConfirmed(false)
    setReviewed(false)
    setFileError(null)
    setSubmitError(null)
    if (files.length > 1) {
      setFile(null)
      setFileError('Choose only one source file.')
      return
    }
    if (!candidate) { setFile(null); return }
    if (!candidate.name.endsWith(extension)) {
      setFile(null)
      setFileError(`Choose a ${extension} source file for this assignment.`)
      return
    }
    if (candidate.size < 1 || candidate.size > MAX_FILE_BYTES) {
      setFile(null)
      setFileError('The source file must be between 1 byte and 256 KiB.')
      return
    }
    setFile(candidate)
  }

  return <>
    <PageHeader eyebrow={`${assignment.language === 'cpp' ? 'C++' : 'Python'} assignment`} title={ui('Submit your solution')} description={assignment.title} />
    <div className="risk-banner risk-banner-neutral"><strong>{ui('Submission rules')}</strong><span>{ui('One file only ·')} {extension} {ui('· maximum 256 KiB. The backend validates UTF-8 source content and assignment eligibility.')}</span></div>
    {statusLoading && !submission && <FeedbackState kind="loading" title={ui('Checking submission status')} message={ui('Checking whether you have already submitted this assignment.')} />}
    {statusError && <FeedbackState kind="error" title={ui('Could not confirm status')} message={ui(statusError)} action={submission ? undefined : { label: ui('Check again'), onClick: () => void refreshSubmission() }} />}
    {submissionUncertain && <div className="risk-banner"><strong>{ui('Submission status needs reconciliation')}</strong><span>{ui('Do not upload the file again until the backend confirms whether it was accepted.')}</span></div>}
    {submission && <Panel title={ui('Submission received')} description={submission.submission.original_filename}>
      <div className="submission-status-heading"><StatusBadge tone={submissionStatusTone(submission.processing_status)}>{ui(submissionStatusLabel(submission.processing_status))}</StatusBadge><span>{ui('Received')} {formatDateTime(submission.submission.accepted_at)}</span></div>
      <p className="body-copy">{ui('Submission ID:')} <code>{submission.submission.id}</code></p>
      <SubmissionProgress status={submission.processing_status} deadline={assignment.deadline_at} />
      <SubmittedSource key={submission.submission.id} assignment={assignment.id} submission={submission.submission.id} />
      {submission.processing_status === 'PUBLISHED' && submission.result && <div className="student-published-result"><span>{ui('Published final score')}</span><strong>{formatScore(submission.result.final_score)} <small>/ 10</small></strong><p>{submission.result.feedback_for_student}</p>{submission.result.criterion_scores && <ul className="check-list">{submission.result.criterion_scores.map(item => <li key={item.criterion_key}>{item.criterion_key} <strong>{item.score}</strong></li>)}</ul>}{submission.result.criterion_scores === null && <p className="body-copy">{ui('The lecturer adjusted the final score; criterion-level scores are not available.')}</p>}<Link className="text-link" to={`/student/assignments/${encodeURIComponent(assignment.id)}/result`}>{ui('Open My Result')} <span aria-hidden="true">→</span></Link></div>}
      {submission.processing_status === 'PUBLISHED' && submission.sandbox && <div className="detail-pair"><span>{ui('Test summary')}</span><strong>{submission.sandbox.passed_count}/{submission.sandbox.total_count} {ui('passed ·')} {submission.sandbox.verdict}</strong></div>}
      <div className="form-actions">{known && <RefreshStatus {...polling} label={ui('Refresh status')} />}<Link className="button button-secondary" to={`/student/assignments/${encodeURIComponent(assignment.id)}/result`}>{ui('My Result')}</Link></div>
    </Panel>}
    {!submission && !statusLoading && !statusError && !submissionUncertain && <Panel title={ui('Source file')} description={`Choose one UTF-8 ${extension} file, up to 256 KiB. Only one submission is allowed.`} className="submit-panel">
      <p className="body-copy">{assignment.deadline_at && ui('Deadline:') + ' ' + formatDateTime(assignment.deadline_at) + ' · '}{ui(remaining(assignment.deadline_at, now))}</p>
      {fileReady && file && <p role="status" className="inline-note">{ui('File type, size and UTF-8 encoding checked.')}</p>}
      <SourceDrop
        id="source-file" accept={extension} disabled={submitting} onFiles={selectFiles}
        title={file?.name ?? ui('Drop your source file here or click to select')}
        hint={file ? ui('Drop or select another file to replace it') : ui('One file only, up to 256 KiB')}
      />
      {fileError && <p className="field-error" role="alert">{ui(fileError)}</p>}
      {file && (
        <>
          <div className="file-row">
            <span className="file-type">{ui('FILE')}</span>
            <span>{file.name} ({fileSize(file.size)})</span>
            <button aria-label={ui('Remove selected file')} className="icon-button" disabled={submitting}
              onClick={() => selectFiles([])} type="button">&times;</button>
          </div>
          <SourcePreview text={preview} />
        </>
      )}
      {submitError && <p className="field-error" role="alert">{ui(submitError)}</p>}
      {submitMessage && <p className="inline-note" role="status">{ui(submitMessage)}</p>}
      <div className="form-actions"><button className="button button-secondary" onClick={() => navigate(`/student/assignments/${assignment.id}`)} type="button">{ui('Cancel')}</button><button className="button button-primary" disabled={!fileReady || statusLoading || submitting} onClick={() => setReviewed(true)} type="button">{ui('Review submission')} <span aria-hidden="true">→</span></button></div>
      {reviewed && fileReady && file && <div className="student-submit-review">
        <strong>{ui('Review:')} {assignment.title}</strong><span>{file.name} · {fileSize(file.size)}</span>
        <label className="assignment-checkbox"><input type="checkbox" checked={confirmed} disabled={submitting}
          onChange={event => setConfirmed(event.target.checked)} /> {ui('I checked this file and understand I cannot submit again.')}</label>
        <button className="button button-primary" disabled={submitting || !confirmed} onClick={() => void confirmSubmission()} type="button">{submitting ? ui('Submitting…') : ui('Submit file')}</button>
      </div>}
    </Panel>}
  </>
}
