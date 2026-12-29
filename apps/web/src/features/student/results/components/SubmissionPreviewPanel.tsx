import { useLanguage } from '../../../../i18n/LanguageProvider.tsx'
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
  const { ui } = useLanguage()
  if (!assignment) return <Panel title={ui('Submission preview')} description={ui('Select an assignment in the table above.')}><FeedbackState kind="empty" title={ui('No assignment selected')} message={ui('Choose an assignment to check its submission receipt.')} /></Panel>

  if (error) return <Panel title={ui('Submission preview')} description={assignment.title}><FeedbackState kind="error" title={ui('Submission status unavailable')} message={ui('Refresh the status before taking any further action.')} /></Panel>

  return <Panel title={ui('Submission preview')} description={assignment.title}>
    {!submission ? <>
      <FeedbackState kind="empty" title={ui('No submission found')} message={ui('The backend has no accepted submission for this assignment and your Student account.')} />
      <Link className="button button-secondary" to={`/student/assignments/${assignment.id}`}>{ui('Open assignment')}</Link>
    </> : <>
      <div className="submission-preview-grid">
        <div><span>{ui('Assignment')}</span><strong>{assignment.title}</strong></div>
        <div><span>{ui('Uploaded file')}</span><strong>{submission.submission.original_filename}</strong></div>
        <div><span>{ui('Received')}</span><strong>{formatDateTime(submission.submission.accepted_at)}</strong></div>
        <div><span>{ui('Status')}</span><strong><StatusBadge tone={submissionStatusTone(submission.processing_status)}>{ui(submissionStatusLabel(submission.processing_status))}</StatusBadge></strong></div>
      </div>
      <SubmissionProgress status={submission.processing_status} deadline={assignment.deadline_at} />
      <SubmittedSource key={submission.submission.id} assignment={assignment.id} submission={submission.submission.id} />
      <Link className="button button-secondary" to={`/student/submit/${assignment.id}`}>{ui('View submission status')}</Link>
    </>}
  </Panel>
}
