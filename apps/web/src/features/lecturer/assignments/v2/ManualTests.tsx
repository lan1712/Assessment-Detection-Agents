import { useState } from 'react'
import type { ManualCase } from '../../../../shared/api/v2/types.ts'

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
  const valid = draft.input.trim() && draft.expected_output.trim()
  return <form autoComplete="off" className="v2-author manual-tests" onSubmit={e => {
    e.preventDefault()
    if (valid && !disabled) save(draft, key, () => update(empty))
  }}>
    <strong>Enter a test case manually</strong>
    <p>{sample ? 'Enter two integers from -1000 to 1000. Verified tests are selected automatically.'
      : 'Custom tests start unverified. Only verified tests can be selected.'}</p>
    <TestFields draft={draft} update={update} />
    <div className="v2-actions">
      <button type="submit" className="button button-primary" disabled={!valid || disabled}>Add test case</button>
      <button type="button" className="text-link" onClick={() => update(empty)}>Clear</button>
    </div>
  </form>
}

export function TestFields({ draft, update }: { draft: ManualCase; update: (value: ManualCase) => void }) {
  return <>
    <div className="v2-options">
      <label className="field">Input
        <textarea required rows={3} maxLength={4096} spellCheck={false} value={draft.input}
          onChange={e => update({ ...draft, input: e.target.value })} />
      </label>
      <label className="field">Expected output
        <textarea required rows={3} maxLength={4096} spellCheck={false} value={draft.expected_output}
          onChange={e => update({ ...draft, expected_output: e.target.value })} />
      </label>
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
