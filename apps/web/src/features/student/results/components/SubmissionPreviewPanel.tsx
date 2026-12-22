import { formatDateTime } from '../../../../shared/display.ts'
import { SubmittedSource } from '../../submissions/SubmittedSource.tsx'
import { SubmissionProgress } from '../../submissions/SubmissionProgress.tsx'
import { Link } from 'react-router'
import { FeedbackState } from '../../../../shared/components/FeedbackState.tsx'
import { Panel } from '../../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../../shared/components/StatusBadge.tsx'
import type { StudentAssignmentSummary } from '../../assignments/assignment.types.ts'
import { submissionStatusLabel, submissionStatusTone } from '../../submissions/submissionPresentation.ts'
import type { StudentSubmissionView } from '../../submissions/submission.types.ts'

export function SubmissionPreviewPanel({ assignment, submission, error = null }: {
  assignment: StudentAssignmentSummary | null
  submission: StudentSubmissionView | null
  error?: string | null
}) {
  if (!assignment) return <Panel title="Submission preview" description="Select an assignment in the table above."><FeedbackState kind="empty" title="No assignment selected" message="Choose an assignment to check its submission receipt." /></Panel>

  if (error) return <Panel title="Submission preview" description={assignment.title}><FeedbackState kind="error" title="Submission status unavailable" message="Refresh the status before taking any further action." /></Panel>

  return <Panel title="Submission preview" description={assignment.title}>
    {!submission ? <>
      <FeedbackState kind="empty" title="No submission found" message="The backend has no accepted submission for this assignment and your Student account." />
      <Link className="button button-secondary" to={`/student/assignments/${assignment.id}`}>Open assignment</Link>
    </> : <>
      <div className="submission-preview-grid">
        <div><span>Assignment</span><strong>{assignment.title}</strong></div>
        <div><span>Uploaded file</span><strong>{submission.submission.original_filename}</strong></div>
        <div><span>Received</span><strong>{formatDateTime(submission.submission.accepted_at)}</strong></div>
        <div><span>Status</span><strong><StatusBadge tone={submissionStatusTone(submission.processing_status)}>{submissionStatusLabel(submission.processing_status)}</StatusBadge></strong></div>
      </div>
      <SubmissionProgress status={submission.processing_status} deadline={assignment.deadline_at} />
      <SubmittedSource key={submission.submission.id} assignment={assignment.id} submission={submission.submission.id} />
      <Link className="button button-secondary" to={`/student/submit/${assignment.id}`}>View submission status</Link>
    </>}
  </Panel>
}
