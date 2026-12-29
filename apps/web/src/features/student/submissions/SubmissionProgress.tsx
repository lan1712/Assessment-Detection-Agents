import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
import { useBeforeDeadline } from '../../../shared/useBeforeDeadline.ts'
import type { SubmissionProcessingStatus } from './submission.types.ts'

const phases = ['Received', 'Processing', 'Review', 'Published']
const descriptions: Record<SubmissionProcessingStatus, [number, string]> = {
  ACCEPTED: [0, 'Your file was saved. Grading is not complete. You do not need to submit again.'],
  JUDGING: [1, 'Testing against the assignment test cases is pending or in progress.'],
  WAITING_EVIDENCE: [1, 'Assessment is waiting for the required checks. No action is needed.'],
  ASSESSING: [1, 'Assessment against the assignment rubric is pending or in progress.'],
  PENDING_REVIEW: [2, 'Your lecturer needs to review and publish the result before you can see your grade.'],
  PUBLISHED: [3, 'Your lecturer has published the result.'],
  PROCESSING_ERROR: [-1, 'Your file was saved, but processing stopped. Refresh the status or contact your lecturer.'],
}

export function SubmissionProgress({ status, deadline }: { status: SubmissionProcessingStatus; deadline?: string | null }) {
  const { ui } = useLanguage()
  const before = useBeforeDeadline(deadline)
  const [current, message] = descriptions[status] ?? [-1, 'Status unavailable. Refresh to check again.']
  return <div className="submission-progress">
    {current >= 0 && <ol aria-label={ui('Submission progress')}>
      {phases.map((phase, index) => <li key={phase} aria-current={index === current ? 'step' : undefined}>{ui(phase)}</li>)}
    </ol>}
    <p role="status" className={current < 0 ? 'field-error' : 'body-copy'}>
      {ui(message)}{status === 'WAITING_EVIDENCE' && before && ' ' + ui('Some checks run in a batch after the submission deadline.')}
    </p>
  </div>
}
