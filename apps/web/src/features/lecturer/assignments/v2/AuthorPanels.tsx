import { useLanguage } from '../../../../i18n/LanguageProvider.tsx'
import { totalPoints, type RubricRow } from '../../../../mocks/authoring.ts'
import { ClassModal } from '../../../classes/ClassModal.tsx'
import { ProblemPreview } from '../../../../shared/components/problem-editor/ProblemPreview.tsx'
import { statementHtml } from '../../../../shared/components/problem-editor/statement.ts'
import type { PublicTest } from '../../../../shared/api/v2/types.ts'
import { problemSupport } from './model.ts'

export function SupportNote({ statement }: { statement: string }) {
  const { ui } = useLanguage()
  const support = problemSupport(statement)
  return <p className={'author-note ' + (support === 'delivery' ? 'supported' : 'limited')}>
    {ui(support === 'delivery' ? 'This sample supports automatic answer checks and simulated submissions.'
      : support === 'tests' ? 'Manual answers can be checked. Simulated submissions require the sum sample.'
      : 'Manual tests for this statement stay unverified. Mock generation and simulated submissions require supported samples.')}
  </p>
}

export function RubricAllocation({ rows }: { rows: RubricRow[] }) {
  const { ui } = useLanguage()
  return <section className="panel rubric-allocation">
    <h2>{ui('Point allocation')}</h2>
    <strong>{totalPoints(rows) / 100} / 10</strong>
    <div className="rubric-meter" aria-hidden="true">
      {rows.map((row, i) => <span key={i} style={{ width: totalPoints([row]) / 10 + '%' }} />)}
    </div>
    {rows.map((row, i) => <div key={i} className="allocation-row">
      <span>{row.key || ui('Criterion') + ' ' + (i + 1)}</span>
      <b>{totalPoints([row]) / 100}</b>
    </div>)}
  </section>
}

type PreviewProps = {
  title: string
  statement: string
  format: 'TEXT' | 'HTML'
  languages: { language: string; template: string }[]
  examples?: PublicTest[]
  close: () => void
}

export function StudentPreview({ title, statement, format, languages, examples, close }: PreviewProps) {
  const { ui } = useLanguage()
  return <ClassModal title={ui('Student preview')} close={close}>
    <ProblemPreview title={title} html={statementHtml(statement, format)} />
    {languages.map(item => <section key={item.language} className="preview-language">
      <strong>{item.language === 'cpp' ? 'C++' : 'Python'}</strong>
      {item.template && <pre>{item.template}</pre>}
    </section>)}
    {examples?.map((item, i) => <section key={i} className="preview-language">
      <strong>{ui('Input')}</strong><pre>{item.input}</pre>
      <strong>{ui('Expected output')}</strong><pre>{item.expected_output}</pre>
    </section>)}
    {!examples && <p className="setup-note">{ui('Public examples appear after approval.')}</p>}
  </ClassModal>
}
