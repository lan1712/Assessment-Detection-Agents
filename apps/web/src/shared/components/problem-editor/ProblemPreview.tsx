import { ProblemViewer } from './ProblemViewer.tsx'
import { statementText } from './statement.ts'

export function ProblemPreview({ title, html }: { title: string; html: string }) {
  return <section className="problem-preview" aria-label="Student preview">
    <h3>{title.trim() || 'Untitled assignment'}</h3>
    {statementText(html) ? <ProblemViewer value={html} format="HTML" /> : <p>No problem statement yet.</p>}
  </section>
}
