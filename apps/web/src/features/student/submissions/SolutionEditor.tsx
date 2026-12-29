import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
import { useLayoutEffect, useRef, useState } from 'react'
import { createCodeEditor, Range, type CodeEditor } from '../../../shared/components/codeEditor.ts'
import type { LanguageConfig } from '../../../shared/api/v2/types.ts'
import { assemble, sections, formatRanges } from '../../../mocks/editorModel.ts'
import { draftEdits } from './solution.ts'

type Edits = Record<number, string>
type Props = { config: LanguageConfig; edits: Edits; onChange: (edits: Edits) => void; busy: boolean }

export default function SolutionEditor({ config, edits, onChange, busy }: Props) {
  const { ui } = useLanguage()
  const host = useRef<HTMLDivElement>(null)
  const instance = useRef<CodeEditor | null>(null)
  const latest = useRef({ onChange, edits, busy })
  const [warning, warn] = useState('')
  useLayoutEffect(() => { latest.current = { onChange, edits, busy } })

  useLayoutEffect(() => {
    const blocks = sections(config)
    let accepted = assemble(blocks, latest.current.edits)
    const view = createCodeEditor(host.current!, accepted, config.language, 'Solution code', latest.current.busy)
    instance.current = view
    const model = view.getModel()!
    const marks = view.createDecorationsCollection()
    function markLocks() {
      let line = 1
      marks.set(blocks.flatMap(block => {
        const first = line
        line += block.text.split('\n').length
        return block.editable ? [] : [{
          range: new Range(first, 1, line - 1, 1),
          options: { isWholeLine: true, className: 'solution-locked', linesDecorationsClassName: 'solution-lock-bar' },
        }]
      }))
    }
    markLocks()
    const subscription = model.onDidChangeContent(event => {
      const source = model.getValue()
      if (event.isFlush) {
        accepted = source
        markLocks()
        warn('')
        return
      }
      // Undoing a rejected edit restores the current draft, not a new change.
      if (event.isUndoing && source === accepted) return
      let next: Edits
      try { next = draftEdits(config, source) }
      catch {
        // Reject the entire transaction, including multi-cursor edits and paste.
        const position = Range.getStartPosition(event.changes[0].range)
        // setValue flushes the entire undo history. Revert just this transaction.
        const version = model.getVersionId()
        const revert = () => {
          if (model.isDisposed() || model.getVersionId() !== version) return
          view.trigger('locked-edit', 'undo', null)
          view.setPosition(position)
        }
        // Monaco locks its history until the current redo has finished.
        if (event.isRedoing) queueMicrotask(revert)
        else revert()
        warn('Edit only the allowed lines. Keep the original line count.')
        return
      }
      accepted = source
      if (config.template && !event.isUndoing && !event.isRedoing) view.pushUndoStop()
      warn('')
      latest.current.onChange(next)
    })
    return () => {
      subscription.dispose()
      view.dispose()
      instance.current = null
    }
  }, [config])

  useLayoutEffect(() => {
    const view = instance.current!
    view.updateOptions({ readOnly: busy, ariaLabel: ui('Solution code') })
    const source = assemble(sections(config), edits)
    if (source !== view.getValue()) view.setValue(source)
  }, [config, edits, busy, ui])

  return <div className="solution-source">
    <div className="solution-canvas" ref={host} />
    <div className="solution-caption" role="status">{ui(warning) ||
      (config.template ? ui('Editable lines:') + ' ' + formatRanges(config.editable_lines) + ' ' + ui('| Shaded lines are locked') : ui('Free editing'))}
    </div>
  </div>
}
