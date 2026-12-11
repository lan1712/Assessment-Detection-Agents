import { vivaQuestions } from '../../../../mocks/fixtures/viva.ts'

export function VivaQuestions() {
  return <section className="panel"><div className="panel-heading"><div><h2>Viva prompts</h2><p>Synthetic prompts for interface preview only.</p></div></div><ol className="check-list">{vivaQuestions.map((question) => <li key={question}>{question}</li>)}</ol></section>
}
