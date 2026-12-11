import { Link, useParams } from 'react-router'
import { studentAssignmentDetail, studentAssignments } from '../../../mocks/fixtures/assignments.ts'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { StatusBadge } from '../../../shared/components/StatusBadge.tsx'
import { assignmentTone } from './assignmentPresentation.ts'

export function AssignmentDetailPage() {
  const { assignmentId } = useParams()
  const assignment = studentAssignments.find((item) => item.id === assignmentId)
  if (!assignment) return <FeedbackState kind="empty" title="Assignment not found" message="Return to your assignment list to choose an available item." />
  return <>
    <PageHeader eyebrow={`${assignment.course} · ${assignment.language}`} title={assignment.title} description="Review the instructions before preparing your solution." action={<StatusBadge tone={assignmentTone(assignment.status)}>{assignment.status}</StatusBadge>} />
    <div className="detail-grid"><Panel title="Problem statement" description="Synthetic demo instructions"><p className="body-copy">{studentAssignmentDetail.statement}</p><div className="example-list">{studentAssignmentDetail.examples.map((example, index) => <div className="example-card" key={example.input}><span className="example-number">Example {index + 1}</span><div><span>Input</span><code>{example.input}</code></div><div><span>Expected output</span><code>{example.output}</code></div></div>)}</div></Panel><aside className="detail-aside"><Panel title="Submission" className="submission-panel"><div className="detail-pair"><span>Status</span><strong>{assignment.status === 'Submitted' ? 'Submitted' : 'Not submitted'}</strong></div><div className="detail-pair"><span>Due date</span><strong>{assignment.dueLabel}</strong></div><div className="detail-pair"><span>Allowed file</span><strong>One source file</strong></div><Link className="button button-primary button-full" to={`/student/submit/${assignment.id}`}>Submit solution <span aria-hidden="true">→</span></Link></Panel><Panel title="Before you submit"><ul className="check-list"><li>Check your file before submitting.</li><li>Submission is shown as a local preview.</li><li>This demo does not send files to a server.</li></ul></Panel></aside></div>
  </>
}
