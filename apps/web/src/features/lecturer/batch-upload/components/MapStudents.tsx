import { StatusBadge } from '../../../../shared/components/StatusBadge.tsx'

type Props = {
  files: string[]
  codes: string[]
  onChange: (codes: string[]) => void
  onBack: () => void
  onNext: () => void
}

export function MapStudents({ files, codes, onChange, onBack, onNext }: Props) {
  const normalized = codes.map(code => code.trim().toUpperCase())
  const ready = normalized.every(Boolean) && new Set(normalized).size === files.length

  return (
    <>
      <p className="body-copy">Review each pairing. Enter one unique synthetic student code per file.</p>
      <div className="mapping-table">
        {files.map((name, index) => {
          const code = normalized[index]
          const duplicate = normalized.indexOf(code) !== normalized.lastIndexOf(code)
          const issue = !code ? 'Required' : duplicate ? 'Duplicate' : null
          return (
            <div key={name} className="mapping-row">
              <span>{name}</span>
              <input aria-label={`Student code for ${name}`} placeholder="Student code"
                aria-invalid={Boolean(issue)} value={codes[index]}
                onChange={event => onChange(codes.map((value, i) => i === index ? event.target.value : value))} />
              <StatusBadge tone={issue ? 'pending' : 'positive'}>{issue ?? 'Ready'}</StatusBadge>
            </div>
          )
        })}
      </div>
      <div className="form-actions">
        <button className="button button-secondary" type="button" onClick={onBack}>Back</button>
        <button className="button button-primary" type="button" disabled={!ready} onClick={onNext}>
          Confirm mock batch
        </button>
      </div>
    </>
  )
}
