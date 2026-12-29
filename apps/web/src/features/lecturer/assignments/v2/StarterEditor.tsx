import { useLanguage } from '../../../../i18n/LanguageProvider.tsx'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createCodeEditor, Range, type CodeEditor } from '../../../../shared/components/codeEditor.ts'
import { parseRanges } from '../../../../mocks/editorModel.ts'
import SolutionEditor from '../../../student/submissions/SolutionEditor.tsx'
import '../../../student/submissions/solutionWorkspace.css'
import { markLines, selectedLines, type SelectionLines, type Starter } from './model.ts'

type Props = {
  starter: Starter
  busy: boolean
  onChange: (change: Partial<Starter>) => void
}

export default function StarterEditor({ starter, busy, onChange }: Props) {
  const { ui, language: locale } = useLanguage()
  const { language, template, ranges } = starter
  const label = language === 'cpp' ? 'C++' : 'Python'
  const templateLabel = locale === 'vi' ? ui('Starter code') + ' ' + label : label + ' template'
  const [preview, setPreview] = useState(false)
  const [selection, select] = useState<SelectionLines>([1, 1])
  const [edits, setEdits] = useState<Record<number, string>>({})
  const host = useRef<HTMLDivElement>(null)
  const instance = useRef<CodeEditor | null>(null)
  const latest = useRef({ onChange, template, busy })
  useLayoutEffect(() => { latest.current = { onChange, template, busy } })

  const result = useMemo(() => {
    if (template.length > 20000) return { error: 'Shorten this template to 20,000 characters.' }
    try {
      return { config: { language, template, editable_lines: parseRanges(template, ranges) } }
    } catch (error) {
      return { error: (error as Error).message }
    }
  }, [template, language, ranges])

  useLayoutEffect(() => {
    const view = createCodeEditor(host.current!, latest.current.template, language, label + ' template', latest.current.busy)
    instance.current = view
    const change = view.onDidChangeModelContent(event => {
      if (event.isFlush) return
      // Inserting or removing lines can move the intended boundaries.
      const shifted = event.changes.some(c => c.range.endLineNumber - c.range.startLineNumber !== c.text.split('\n').length - 1)
      latest.current.onChange({ template: view.getValue(), ...(shifted ? { ranges: '' } : {}) })
    })
    const cursor = view.onDidChangeCursorSelection(({ selection: s }) => {
      select(selectedLines(s.startLineNumber, s.endLineNumber, s.endColumn))
    })
    return () => {
      change.dispose()
      cursor.dispose()
      view.dispose()
      instance.current = null
    }
  }, [language, label])

  useLayoutEffect(() => {
    const view = instance.current!
    view.updateOptions({ readOnly: busy || preview, ariaLabel: templateLabel })
    if (view.getValue() !== template) view.setValue(template)
    const marks = view.createDecorationsCollection((result.config?.editable_lines ?? []).map(r => ({
      range: new Range(r.from_line, 1, r.to_line, 1),
      options: { isWholeLine: true, className: 'starter-open', linesDecorationsClassName: 'starter-bar' },
    })))
    return () => marks.clear()
  }, [result, template, busy, preview, templateLabel])

  const canMark = !!template && (!!result.config || !ranges.trim()) && template.length <= 20000
  function mark(editable: boolean) {
    onChange({ ranges: markLines(template, ranges, selection, editable) })
  }

  return <div className="starter-tools">
    <div className="starter-header">
      <strong>{preview ? ui('Student preview') : templateLabel}</strong>
      <button type="button" className="button button-secondary" disabled={!result.config}
        onClick={() => { setEdits({}); setPreview(!preview) }}>
        {preview ? ui('Back to template') : ui('Preview as Student')}
      </button>
    </div>
    <div hidden={preview}>
      <div className="starter-canvas" ref={host} />
      {template && <>
        <div className="starter-actions">
          <span>{selection[0] === selection[1] ? ui('Line') + ' ' + selection[0] : ui('Lines') + ' ' + selection.join('-')}</span>
          <button type="button" className="button button-secondary" disabled={!canMark}
            onClick={() => mark(true)}>{ui('Allow editing')}</button>
          <button type="button" className="button button-secondary" disabled={!canMark || !ranges}
            onClick={() => mark(false)}>{ui('Lock lines')}</button>
        </div>
        <label className="field">{label} {ui('editable lines')}
          <input required placeholder="2-4, 7" value={ranges} aria-invalid={!result.config}
            onChange={e => onChange({ ranges: e.target.value })} />
        </label>
      </>}
      {result.error && <p role="alert" className="field-error">{ui(result.error)}</p>}
      {!template && <p>{ui('Free editing. Add starter code to restrict which lines students can edit.')}</p>}
    </div>
    {preview && result.config && <>
      <SolutionEditor config={result.config} edits={edits} onChange={setEdits} busy={busy} />
      <p>{ui('Try editing as a student. Preview changes are discarded when you go back.')}</p>
    </>}
  </div>
}
