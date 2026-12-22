import { formatDateTime, formatScore } from '../../../../shared/display.ts'
import { FeedbackState } from '../../../../shared/components/FeedbackState.tsx'
import { Panel } from '../../../../shared/components/Panel.tsx'
import type { StudentAssignmentRubricCriterion, StudentAssignmentSummary } from '../../assignments/assignment.types.ts'
import type { StudentSubmissionView } from '../../submissions/submission.types.ts'
import { buildCriterionBreakdown } from '../studentResultsPresentation.ts'

export function PublishedResultPanel({
  assignment,
  submission,
  rubric,
  rubricError,
}: {
  assignment: StudentAssignmentSummary | null
  submission: StudentSubmissionView | null
  rubric: StudentAssignmentRubricCriterion[] | null
  rubricError: string | null
}) {
  const result = submission?.processing_status === 'PUBLISHED' ? submission.result : null
  const criteria = result ? buildCriterionBreakdown(result.criterion_scores, rubric ?? []) : null

  return <Panel title="Published result" description={assignment?.title ?? 'Select an assignment'}>
    {!assignment ? <FeedbackState kind="empty" title="No assignment selected" message="Choose an assignment to view its published result." />
      : !result ? <FeedbackState kind="empty" title="No published result yet" message="Your final score and feedback will appear here after the lecturer publishes them." />
        : <div className="published-result-content">
          <div className="published-score"><span>Final score</span><strong>{formatScore(result.final_score)}<small> / 10</small></strong></div>
          {submission?.sandbox && <div className="detail-pair"><span>Test summary</span>
            <strong>{submission.sandbox.passed_count}/{submission.sandbox.total_count} passed · {submission.sandbox.verdict}</strong>
          </div>}
          <div className="published-feedback"><h3>Lecturer feedback</h3><p>{result.feedback_for_student || 'No written feedback was provided.'}</p></div>
          {result.criterion_scores === null
            ? <p className="body-copy">The lecturer adjusted the final score, so criterion-level scores are not available.</p>
            : !rubric && !rubricError && result.criterion_scores.length > 0
              ? <p role="status">Loading score breakdown...</p>
            : rubricError
              ? <FeedbackState kind="error" title="Rubric labels unavailable" message="The published score is available, but criterion labels could not be loaded." />
              : criteria && criteria.length > 0
                ? <div className="published-breakdown"><h3>Score breakdown</h3><ul className="check-list">{criteria.map((item, index) => {
                  const score = Number(item.score)
                  const max = Number(item.maxScore)
                  return <li key={`${item.label}-${index}`}>
                    <span>{item.label}</span><strong>{item.score}{item.maxScore ? ` / ${item.maxScore}` : ''}</strong>
                    {item.score?.trim() && Number.isFinite(max) && max > 0 && score >= 0 && score <= max &&
                      <progress aria-label={item.label} value={score} max={max} />}
                  </li>
                })}</ul></div>
                : <p className="body-copy">No criterion-level breakdown was returned with this result.</p>}
          <p className="published-at">Published {formatDateTime(result.published_at)}</p>
        </div>}
  </Panel>
}
