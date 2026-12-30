import { useLanguage } from '../../../../i18n/LanguageProvider.tsx'
import { ClassModal } from '../../../classes/ClassModal.tsx'
import { useConfirmation } from '../../../../shared/components/Confirmation.tsx'
import { useId, useState } from 'react'
import type { ManualCase } from '../../../../shared/api/v2/types.ts'
import { testFieldError, testFieldLimit, validTestCase } from './model.ts'

const empty: ManualCase = { input: '', expected_output: '', visibility: 'HIDDEN' }

type Props = {
  sample: boolean
  busy: boolean
  error: string
  close: () => void
  disabled: boolean
  save: (data: ManualCase, key: string, reset: () => void) => void
}

export function ManualTests({ sample, disabled, busy, error, close, save }: Props) {
  const { ui } = useLanguage()
  const [draft, setDraft] = useState(empty)
  const [key, setKey] = useState(() => crypto.randomUUID())
  function update(next: ManualCase) {
    setDraft(next)
    setKey(crypto.randomUUID())
  }
  const valid = validTestCase(draft, testFieldLimit.manual)
  const { ask, dialog } = useConfirmation(draft)
  function cancel() {
    if (!draft.input && !draft.expected_output) return close()
    ask({ title: 'Discard test edits?', message: 'Your unsaved test changes will be lost.',
      action: 'Discard changes', danger: true, accept: close })
  }
  return <>
    <ClassModal title={ui('Enter a test case manually')} close={cancel} busy={busy}>
      <form autoComplete="off" className="v2-author manual-tests" onSubmit={e => {
        e.preventDefault()
        if (valid && !disabled) save(draft, key, () => update(empty))
      }}>
        <fieldset className="v2-author" disabled={busy}>
          {error && <p role="alert" className="field-error">{ui(error)}</p>}
          <p>{sample ? ui('Enter two integers from -1000 to 1000. Verified tests are selected automatically.')
            : ui('Manual tests for this statement stay unverified. Mock generation and simulated submissions require supported samples.')}</p>
          <TestFields draft={draft} limit={testFieldLimit.manual} update={update} />
          <div className="v2-actions">
            <button type="submit" className="button button-primary" disabled={!valid || disabled}>{ui('Add test case')}</button>
            <button type="button" className="text-link" onClick={() => update(empty)}>{ui('Clear')}</button>
          </div>
        </fieldset>
      </form>
    </ClassModal>
    {dialog}
  </>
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
