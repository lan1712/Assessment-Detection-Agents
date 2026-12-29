import { useLanguage } from '../i18n/LanguageProvider.tsx'
import type { PublicTest } from '../shared/api/v2/types.ts'
import { editTest, generateTests, newTest, rubricError, totalPoints, type Authoring, type Case, type RubricRow } from './authoring.ts'

export function RubricEditor({ rows, onChange, maxRows = Infinity }: {
  rows: RubricRow[]; onChange: (rows: RubricRow[]) => void; maxRows?: number
}) {
  const { ui } = useLanguage()
  function update(index: number, patch: Partial<RubricRow>) {
    onChange(rows.map((row, i) => i === index ? { ...row, ...patch } : row))
  }
  const error = rubricError(rows)
  return <>
    {rows.map((row, i) => <fieldset className="assignment-form-card" key={i}>
      <legend>{ui('Criterion')} {i + 1}</legend>
      <label className="field">{ui('Key')}<input value={row.key} onChange={e => update(i, { key: e.target.value })} /></label>
      <label className="field">{ui('Points')}<input inputMode="decimal" value={row.points} onChange={e => update(i, { points: e.target.value })} /></label>
      <label className="field field-wide">{ui('Description')}<textarea rows={2} value={row.description}
        onChange={e => update(i, { description: e.target.value })} /></label>
      <button type="button" className="text-link" disabled={rows.length === 1}
        onClick={() => onChange(rows.filter((_, j) => j !== i))}>{ui('Remove criterion')}</button>
    </fieldset>)}
    <div className="problem-tools">
      <button type="button" className="button button-secondary" disabled={rows.length >= maxRows} onClick={() => onChange([...rows,
        { key: '', description: '', points: '' }])}>{ui('+ Add criterion')}</button>
      <p role="status" className={'rubric-total' + (error ? '' : ' is-valid')}>{ui('Total:')} {(totalPoints(rows) / 100).toFixed(2)} {ui('/ 10.00 points')}</p>
    </div>
    {error && <p role="alert" className="field-error">{ui(error)}</p>}
  </>
}

export function TestEditor({ tests, onChange }: { tests: Case[]; onChange: (rows: Case[]) => void }) {
  function replace(next: Case) {
    onChange(tests.map(t => t.id === next.id ? next : t))
  }
  return <>
    <div className="mock-choices">
      <button type="button" className="button button-secondary" onClick={() => onChange([...tests, newTest()])}>+ Add test case</button>
      <button type="button" className="button button-secondary" onClick={() => onChange([...tests, ...generateTests(tests)])}>
        {tests.length ? 'Generate more mock tests' : 'Generate mock tests'}
      </button>
      <span role="status" className="body-copy">{tests.filter(t => t.selected).length} of {tests.length} selected</span>
    </div>
    <p className="body-copy">Generated examples add two integers. Adapt them to your problem and check each result yourself. No code runs.</p>
    {tests.map((t, i) => <fieldset className="assignment-form-card" key={t.id}>
      <legend>Test case {i + 1}</legend>
      <label className="field">Input<textarea className="mock-code" rows={3} value={t.input}
        onChange={e => replace(editTest(t, { input: e.target.value }))} /></label>
      <label className="field">Expected output<textarea className="mock-code" rows={3} value={t.expected_output}
        onChange={e => replace(editTest(t, { expected_output: e.target.value }))} /></label>
      <label className="field">Visibility<select value={t.visibility}
        onChange={e => replace(editTest(t, { visibility: e.target.value === 'PUBLIC' ? 'PUBLIC' : 'HIDDEN' }))}>
        <option value="HIDDEN">Hidden</option><option value="PUBLIC">Public to students</option>
      </select></label>
      <div className="mock-choices">
        <label className="assignment-checkbox"><input type="checkbox" checked={t.verified} disabled={!t.expected_output.trim()}
          onChange={e => replace({ ...t, verified: e.target.checked, selected: e.target.checked })} />Verified</label>
        <label className="assignment-checkbox"><input type="checkbox" checked={t.selected} disabled={!t.verified}
          onChange={e => replace({ ...t, selected: e.target.checked })} />Selected</label>
      </div>
      <button type="button" className="text-link" onClick={() => onChange(tests.filter(row => row.id !== t.id))}>Remove test case</button>
    </fieldset>)}
  </>
}

export function Examples({ tests }: { tests: PublicTest[] }) {
  const { ui } = useLanguage()
  return <div className="assignment-form-list">{tests.map((test, i) =>
    <fieldset className="assignment-form-card mock-example" key={i}>
      <legend>{ui('Test case')} {i + 1}{'visibility' in test && (test.visibility === 'PUBLIC' ? ' ' + ui('· Public') : ' ' + ui('· Hidden'))}</legend>
      <div>{ui('Input')}<pre>{test.input || ui('(empty)')}</pre></div>
      <div>{ui('Expected output')}<pre>{test.expected_output}</pre></div>
    </fieldset>)}</div>
}

export function GradingSummary({ data }: { data: Authoring }) {
  return <div className="mock-fields">
    <h3>Rubric · {(totalPoints(data.rubric) / 100).toFixed(2)} points</h3>
    {data.rubric.map(row => <div className="mock-row" key={row.key}>
      <b>{row.key}</b><span>{row.description}</span><strong>{row.points} pts</strong>
    </div>)}
    <h3>Selected test cases · {data.tests.length}</h3>
    <Examples tests={data.tests} />
  </div>
}
