import { statementHtml, type Format } from './statement.ts'
import './statement.css'

export function ProblemViewer({ value, format }: { value: string; format?: Format }) {
  if (format !== 'HTML') return <div style={{ whiteSpace: 'pre-wrap' }}>{value}</div>
  return <div className="problem-content" dangerouslySetInnerHTML={{ __html: statementHtml(value, format) }} />
}
