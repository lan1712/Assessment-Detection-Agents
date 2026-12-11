import { useParams } from 'react-router'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { MatchedCodeViewer } from './components/MatchedCodeViewer.tsx'
import { ReviewForm } from './components/ReviewForm.tsx'
import { SimilarityReport } from './components/SimilarityReport.tsx'
import { VivaQuestions } from './components/VivaQuestions.tsx'

export function SubmissionReviewPage() {
  const { submissionId } = useParams()
  return <><PageHeader eyebrow="Lecturer workspace · synthetic demo" title="Submission review" description={`Synthetic submission ${submissionId ?? 'demo-01'}.`} /><SimilarityReport /><div className="review-grid"><MatchedCodeViewer /><section className="panel review-signals"><div className="panel-heading"><div><h2>Review signals</h2><p>Mock data · not connected to an assessment API.</p></div></div><div className="similarity-value"><span>Similarity signal</span><strong>Mock · review</strong></div><p className="body-copy">A similarity signal needs human review in context. It is not a conclusion on its own.</p><div className="detail-pair"><span>AI assessment</span><strong>Mock unavailable</strong></div><div className="detail-pair"><span>Final score</span><strong>Not published</strong></div></section></div><div className="review-grid"><VivaQuestions /><ReviewForm /></div></>
}
