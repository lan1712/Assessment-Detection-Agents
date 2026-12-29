import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
import { ProblemViewer } from './ProblemViewer.tsx'
import { statementText } from './statement.ts'

export function ProblemPreview({ title, html }: { title: string; html: string }) {
  const { ui } = useLanguage()
  return <section className="problem-preview" aria-label={ui('Student preview')}>
    <h3>{title.trim() || ui('Untitled assignment')}</h3>
    {statementText(html) ? <ProblemViewer value={html} format="HTML" /> : <p>{ui('No problem statement yet.')}</p>}
  </section>
}
