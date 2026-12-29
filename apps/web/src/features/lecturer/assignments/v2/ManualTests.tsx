import { useLanguage } from '../../../../i18n/LanguageProvider.tsx'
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
  const { ui } = useLanguage()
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
    <strong>{ui('Enter a test case manually')}</strong>
    <p>{sample ? ui('Enter two integers from -1000 to 1000. Verified tests are selected automatically.')
      : ui('Custom tests start unverified. Only verified tests can be selected.')}</p>
    <TestFields draft={draft} limit={testFieldLimit.manual} update={update} />
    <div className="v2-actions">
      <button type="submit" className="button button-primary" disabled={!valid || disabled}>{ui('Add test case')}</button>
      <button type="button" className="text-link" onClick={() => update(empty)}>{ui('Clear')}</button>
    </div>
  </form>
}

type FieldProps = {
  draft: ManualCase
  limit: number
  update: (value: ManualCase) => void
}

export function TestFields({ draft, limit, update }: FieldProps) {
  const { ui } = useLanguage()
  const id = useId()
  return <>
    <div className="v2-options">
      {(['input', 'expected_output'] as const).map(key => {
        const fieldId = id + '-' + key
        const value = draft[key]
        const error = value && testFieldError(value, limit)
        return <div key={key} className="field test-field">
          <label htmlFor={fieldId}>{ui(key === 'input' ? 'Input' : 'Expected output')}</label>
          <textarea id={fieldId} required rows={3} spellCheck={false} value={value}
            aria-invalid={!!error} aria-describedby={fieldId + '-hint'}
            onChange={e => update({ ...draft, [key]: e.target.value })} />
          <div id={fieldId + '-hint'} className="test-field-hint">
            {error && <span role="alert">{ui(error)}</span>}
            <span>{value.length} / {limit}</span>
          </div>
        </div>
      })}
    </div>
    <div className="test-visibility" role="group" aria-label={ui('Student visibility')}>
      <span>{ui('Student visibility')}</span>
      {(['HIDDEN', 'PUBLIC'] as const).map(value => {
        const active = draft.visibility === value
        return <button key={value} type="button" aria-pressed={active}
          className={'button ' + (active ? 'button-primary' : 'button-secondary')}
          onClick={() => { if (!active) update({ ...draft, visibility: value }) }}>
          {active && <span aria-hidden="true">{'\u2713'}</span>}
          {ui(value === 'PUBLIC' ? 'Visible' : 'Hidden')}
        </button>
      })}
    </div>
  </>
}
