import { useEffect, useRef, useState } from 'react'
import type { ManualCase, TestDraft } from '../../../../shared/api/v2/types.ts'
import { TestFields } from './ManualTests.tsx'
import { sourceLabel, testActions } from './model.ts'
import { useAction } from './requests.ts'
import type { V2Client } from '../../../../app/workspace.ts'
import { ApiError } from '../../../../shared/api/errors.ts'

type Props = {
  revision: string
  test: TestDraft
  api: V2Client
  close: () => void
  changed: (next: TestDraft) => void
  conflict: (locked: boolean) => void
}

export function TestEditor({ revision, test, api, close, changed, conflict }: Props) {
  const [intent] = useState(() => crypto.randomUUID())
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState<ManualCase>(() => ({
    input: test.input, expected_output: test.expected_output, visibility: test.visibility,
  }))
  const { busy, run, error, clear } = useAction()
  const { save, verify } = testActions(test, draft)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  function submit(kind: 'save' | 'verify') {
    if (!test.version || busy || !(kind === 'save' ? save : verify)) return
    if (kind === 'verify' && !window.confirm('Confirm that the saved answer and visibility are correct?')) return
    const version = test.version
    void run(async () => {
      try {
        const result = kind === 'save'
          ? await api.editTest(revision, test.id, { ...draft, version })
          : await api.verifyTest(revision, test.id, { version }, intent)
        changed(result.test)
      } catch (cause) {
        if (cause instanceof ApiError) {
          if (cause.code === 'STALE_TEST') return conflict(false)
          if (cause.code === 'IMMUTABLE' || cause.code === 'STALE_PREVIEW') return conflict(true)
        }
        throw cause
      }
    })
  }
  return <dialog className="test-editor" ref={dialog} aria-labelledby="test-editor-title"
    onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <fieldset className="v2-author" disabled={busy} aria-busy={busy}>
      <h2 id="test-editor-title">Edit test case</h2>
      <strong>{sourceLabel(test)}</strong>
      {test.verified && <p>Saving changes clears verification and removes this test from the selection.</p>}
      <TestFields draft={draft} update={value => { clear(); setDraft(value) }} />
      {save && <p>Save your changes, then review the saved test before verifying it.</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="v2-actions">
        <button type="button" className="text-link" onClick={close}>Cancel</button>
        <button type="button" className="button button-secondary" disabled={!save}
          onClick={() => submit('save')}>Save changes</button>
        <button type="button" className="button button-primary" disabled={!verify}
          onClick={() => submit('verify')}>Verify</button>
      </div>
    </fieldset>
  </dialog>
}
