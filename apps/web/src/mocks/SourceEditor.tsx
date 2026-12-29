import { useLanguage } from '../i18n/LanguageProvider.tsx'
import { memo } from 'react'
import type { LanguageConfig } from '../shared/api/v2/types.ts'
import { labels } from './languages.ts'
import { sections, tokens, type Block } from './editorModel.ts'
import './sourceEditor.css'

const Highlight = memo(function Highlight({ text, language }: { text: string; language: LanguageConfig['language'] }) {
  return <>{tokens(text, language).map((token, index) => token.kind
    ? <span className={'ide-' + token.kind} key={index}>{token.text}</span> : token.text)}</>
})

type Props = {
  config: LanguageConfig
  edits: Record<number, string>
  onEdit: (index: number, value: string) => void
  preview?: boolean
}

export function SourceEditor({ config, edits, onEdit, preview = false }: Props) {
  const { ui } = useLanguage()
  let blocks: Block[]
  try { blocks = sections(config) }
  catch { return <p role="alert" className="field-error">{ui('No valid editable lines. Ask your lecturer for a template with editable lines.')}</p> }
  let next = 1
  return <div className="mock-ide">
    <div className="ide-heading">
      <strong>{labels[config.language]} {ui(preview ? 'preview' : 'editor')}</strong>
      <span>{config.template ? ui('Editable lines are marked in green.') : ui('Free editing')}</span>
    </div>
    <div className="ide-scroll" tabIndex={0} role="region" aria-label={ui('Source code')}>
      <div className="ide-document">
        {blocks.map((block, i) => {
          const text = block.editable ? edits[i] ?? block.text : block.text
          const first = next
          const count = text.split('\n').length
          next += count
          const numbers = Array.from({ length: count }, (_, j) => j + first).join('\n')
          return <div className={'ide-block ' + (block.editable ? 'ide-open' : 'ide-locked')} key={i}>
            <span className="ide-label">{ui(block.editable ? 'Edit' : 'Locked')}</span>
            <span className="ide-numbers" aria-hidden="true">{numbers}</span>
            <div className="ide-content">
              <pre aria-hidden={block.editable && !preview}>
                <Highlight text={text} language={config.language} />
                {'\u200b'}
              </pre>
              {block.editable && !preview && <textarea aria-label={labels[config.language] + ' code from line ' + first}
                wrap="off" autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false}
                value={text} onChange={event => onEdit(i, event.target.value)} />}
            </div>
          </div>
        })}
      </div>
    </div>
  </div>
}
