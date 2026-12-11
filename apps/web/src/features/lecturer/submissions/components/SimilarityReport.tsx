import { similarityPreview } from '../../../../mocks/fixtures/similarity.ts'

export function SimilarityReport() {
  return <div className="risk-banner"><strong>{similarityPreview.label}</strong><span>{similarityPreview.explanation}</span></div>
}
