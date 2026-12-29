import { useLanguage } from '../../../../i18n/LanguageProvider.tsx'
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
  const { ui } = useLanguage()
  const result = submission?.processing_status === 'PUBLISHED' ? submission.result : null
  const criteria = result ? buildCriterionBreakdown(result.criterion_scores, rubric ?? []) : null

  return <Panel title={ui('Published result')} description={assignment?.title ?? ui('Select an assignment')}>
    {!assignment ? <FeedbackState kind="empty" title={ui('No assignment selected')} message={ui('Choose an assignment to view its published result.')} />
      : !result ? <FeedbackState kind="empty" title={ui('No published result yet')} message={ui('Your final score and feedback will appear here after the lecturer publishes them.')} />
        : <div className="published-result-content">
          <div className="published-score"><span>{ui('Final score')}</span><strong>{formatScore(result.final_score)}<small> / 10</small></strong></div>
          {submission?.sandbox && <div className="detail-pair"><span>{ui('Test summary')}</span>
            <strong>{submission.sandbox.passed_count}/{submission.sandbox.total_count} {ui('passed ·')} {submission.sandbox.verdict}</strong>
          </div>}
          <div className="published-feedback"><h3>{ui('Lecturer feedback')}</h3><p>{result.feedback_for_student || ui('No written feedback was provided.')}</p></div>
          {result.criterion_scores === null
            ? <p className="body-copy">{ui('The lecturer adjusted the final score, so criterion-level scores are not available.')}</p>
            : !rubric && !rubricError && result.criterion_scores.length > 0
              ? <p role="status">{ui('Loading score breakdown...')}</p>
            : rubricError
              ? <FeedbackState kind="error" title={ui('Rubric labels unavailable')} message={ui('The published score is available, but criterion labels could not be loaded.')} />
              : criteria && criteria.length > 0
                ? <div className="published-breakdown"><h3>{ui('Score breakdown')}</h3><ul className="check-list">{criteria.map((item, index) => {
                  const score = Number(item.score)
                  const max = Number(item.maxScore)
                  return <li key={`${item.label}-${index}`}>
                    <span>{item.label}</span><strong>{item.score}{item.maxScore ? ` / ${item.maxScore}` : ''}</strong>
                    {item.score?.trim() && Number.isFinite(max) && max > 0 && score >= 0 && score <= max &&
                      <progress aria-label={item.label} value={score} max={max} />}
                  </li>
                })}</ul></div>
                : <p className="body-copy">{ui('No criterion-level breakdown was returned with this result.')}</p>}
          <p className="published-at">{ui('Published')} {formatDateTime(result.published_at)}</p>
        </div>}
  </Panel>
}
