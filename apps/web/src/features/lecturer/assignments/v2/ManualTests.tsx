import { useId, useState } from 'react'
import type { ManualCase } from '../../../../shared/api/v2/types.ts'
import { testFieldError, testFieldLimit, validTestCase } from './model.ts'

const empty: ManualCase = { input: '', expected_output: '', visibility: 'HIDDEN' }

type Props = {
  sample: boolean
  disabled: boolean
  save: (data: ManualCase, key: string, reset: () => void) => void
}

export function ManualTests({ sample, disabled, save }: Props) {
  const [draft, setDraft] = useState(empty)
  const [key, setKey] = useState(() => crypto.randomUUID())
  function update(next: ManualCase) {
    setDraft(next)
    setKey(crypto.randomUUID())
  }
  const valid = validTestCase(draft, testFieldLimit.manual)
  return <form autoComplete="off" className="v2-author manual-tests" onSubmit={e => {
    e.preventDefault()
    if (valid && !disabled) save(draft, key, () => update(empty))
  }}>
    <strong>Enter a test case manually</strong>
    <p>{sample ? 'Enter two integers from -1000 to 1000. Verified tests are selected automatically.'
      : 'Custom tests start unverified. Only verified tests can be selected.'}</p>
    <TestFields draft={draft} limit={testFieldLimit.manual} update={update} />
    <div className="v2-actions">
      <button type="submit" className="button button-primary" disabled={!valid || disabled}>Add test case</button>
      <button type="button" className="text-link" onClick={() => update(empty)}>Clear</button>
    </div>
  </form>
}

type FieldProps = {
  draft: ManualCase
  limit: number
  update: (value: ManualCase) => void
}

export function TestFields({ draft, limit, update }: FieldProps) {
  const id = useId()
  return <>
    <div className="v2-options">
      {(['input', 'expected_output'] as const).map(key => {
        const fieldId = id + '-' + key
        const value = draft[key]
        const error = value && testFieldError(value, limit)
        return <div key={key} className="field test-field">
          <label htmlFor={fieldId}>{key === 'input' ? 'Input' : 'Expected output'}</label>
          <textarea id={fieldId} required rows={3} spellCheck={false} value={value}
            aria-invalid={!!error} aria-describedby={fieldId + '-hint'}
            onChange={e => update({ ...draft, [key]: e.target.value })} />
          <div id={fieldId + '-hint'} className="test-field-hint">
            {error && <span role="alert">{error}</span>}
            <span>{value.length} / {limit}</span>
          </div>
        </div>
      })}
    </div>
    <div className="test-visibility" role="group" aria-label="Student visibility">
      <span>Student visibility</span>
      {(['HIDDEN', 'PUBLIC'] as const).map(value => {
        const active = draft.visibility === value
        return <button key={value} type="button" aria-pressed={active}
          className={'button ' + (active ? 'button-primary' : 'button-secondary')}
          onClick={() => { if (!active) update({ ...draft, visibility: value }) }}>
          {active && <span aria-hidden="true">{'\u2713'}</span>}
          {value === 'PUBLIC' ? 'Visible' : 'Hidden'}
        </button>
      })}
    </div>
  </>
}
