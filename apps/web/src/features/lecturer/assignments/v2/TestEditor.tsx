import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ClassModal } from '../../../classes/ClassModal.tsx'
import type { ManualCase, TestDraft } from '../../../../shared/api/v2/types.ts'
import { useConfirmation } from '../../../../shared/components/Confirmation.tsx'
import { TestFields } from './ManualTests.tsx'
import { sourceLabel, testActions, testFieldLimit } from './model.ts'
import { useAction } from './requests.ts'
import type { V2Client } from '../../../../app/workspace.ts'
import { ApiError } from '../../../../shared/api/errors.ts'

export type TestChanges = Partial<ManualCase> & { message: string }

function unsavedChanges(test: TestDraft, draft: ManualCase, message: string): TestChanges | undefined {
  const changes: Partial<ManualCase> = {}
  if (draft.input !== test.input) changes.input = draft.input
  if (draft.expected_output !== test.expected_output) changes.expected_output = draft.expected_output
  if (draft.visibility !== test.visibility) changes.visibility = draft.visibility
  if (Object.keys(changes).length) return { ...changes, message }
}

export function TestRecovery({ changes, close }: { changes: TestChanges; close: () => void }) {
  return <ClassModal title="Unsaved changes" close={close}>
    <div className="v2-author">
      <p role="alert">{changes.message} Copy your changes before closing this window.</p>
      {changes.input !== undefined && <label className="field">Input
        <textarea data-initial readOnly rows={3} value={changes.input} />
      </label>}
      {changes.expected_output !== undefined && <label className="field">Expected output
        <textarea data-initial readOnly rows={3} value={changes.expected_output} />
      </label>}
      {changes.visibility && <p data-initial tabIndex={-1}>Visibility: {changes.visibility === 'PUBLIC' ? 'Visible' : 'Hidden'}</p>}
      <div className="v2-actions">
        <button type="button" className="button button-secondary" onClick={close}>Dismiss</button>
      </div>
    </div>
  </ClassModal>
}

type Props = {
  revision: string
  test: TestDraft
  api: V2Client
  close: () => void
  checking: boolean
  unavailable: string
  stale: (changes?: TestChanges) => void
  changed: (next: TestDraft) => void
  conflict: (locked: boolean, changes?: TestChanges) => void
}

export function TestEditor({ revision, test, api, close, changed, conflict, checking, unavailable, stale }: Props) {
  const [intent] = useState(() => crypto.randomUUID())
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState<ManualCase>(() => ({
    input: test.input, expected_output: test.expected_output, visibility: test.visibility,
  }))
  const { busy, run, error, clear } = useAction()
  const blocked = checking || !!unavailable
  const { ask, dialog: confirmation } = useConfirmation(blocked ? null : draft)
  const { save, verify } = testActions(test, draft)
  useLayoutEffect(() => {
    // Let this editor finish its own save before handling a different version.
    if (!unavailable || busy) return
    stale(unsavedChanges(test, draft, unavailable))
  }, [unavailable, busy, draft, test, stale])
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  function submit(kind: 'save' | 'verify') {
    if (!test.version || busy || blocked || !(kind === 'save' ? save : verify)) return
    const version = test.version
    void run(async () => {
      try {
        const result = kind === 'save'
          ? await api.editTest(revision, test.id, { ...draft, version })
          : await api.verifyTest(revision, test.id, { version }, intent)
        changed(result.test)
      } catch (cause) {
        if (cause instanceof ApiError) {
          if (cause.code === 'STALE_TEST' || cause.status === 404)
            return conflict(false, unsavedChanges(test, draft, 'This test changed or is no longer available.'))
          if (cause.code === 'IMMUTABLE' || cause.code === 'STALE_PREVIEW')
            return conflict(true, unsavedChanges(test, draft, 'This revision is no longer editable.'))
        }
        throw cause
      }
    })
  }
  return <><dialog className="test-editor" ref={dialog} aria-labelledby="test-editor-title"
    onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <fieldset className="v2-author" disabled={busy} aria-busy={busy}>
      <h2 id="test-editor-title">Edit test case</h2>
      <strong>{sourceLabel(test)}</strong>
      {test.verified && <p>Saving changes clears verification and removes this test from the selection.</p>}
      <TestFields draft={draft} limit={testFieldLimit.gemini} update={value => { clear(); setDraft(value) }} />
      {checking && <p role="status">Checking the latest test version…</p>}
      {save && !blocked && <p>Save your changes, then review the saved test before verifying it.</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="v2-actions">
        <button type="button" className="text-link" onClick={close}>Cancel</button>
        <button type="button" className="button button-secondary" disabled={blocked || !save}
          onClick={() => submit('save')}>Save changes</button>
        <button type="button" className="button button-primary" disabled={blocked || !verify}
          onClick={() => ask({
            title: 'Verify test?', message: 'Confirm that the saved answer and visibility are correct.',
            action: 'Verify test', accept: () => submit('verify'),
          })}>Verify</button>
      </div>
    </fieldset>
  </dialog>{confirmation}</>
}
