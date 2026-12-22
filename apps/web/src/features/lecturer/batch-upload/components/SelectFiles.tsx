import { useState } from 'react'
import { SourceDrop } from '../../../../shared/components/SourceDrop.tsx'

type Props = { files: string[]; onSelect: (names: string[]) => void; onNext: () => void }

export function batchError(names: string[]) {
  if (!names.length || names.length > 30) return 'Select between 1 and 30 files.'
  if (names.some(name => !/\.(cpp|py)$/.test(name))) return 'Choose only .cpp or .py files.'
  if (new Set(names).size !== names.length) return 'Choose files with distinct names.'
  return null
}

export function SelectFiles({ files, onSelect, onNext }: Props) {
  const [error, setError] = useState<string | null>(null)

  return (
    <>
      <SourceDrop id="batch-files" title="Drop source files here or click to select"
        hint="Up to 30 files · .cpp or .py" accept=".cpp,.py" multiple
        onFiles={selection => {
          const names = selection.map(file => file.name)
          const issue = batchError(names)
          setError(issue)
          onSelect(issue ? [] : names)
        }} />
      {error && <p role="alert" className="field-error">{error}</p>}
      {files.length > 0 && <ul className="check-list">{files.map(name => <li key={name}>{name}</li>)}</ul>}
      <div className="form-actions">
        <button type="button" className="button button-primary" disabled={!files.length} onClick={onNext}>
          Map students ({files.length})
        </button>
      </div>
    </>
  )
}
