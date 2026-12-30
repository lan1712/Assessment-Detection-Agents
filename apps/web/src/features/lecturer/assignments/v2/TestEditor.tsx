import { useLanguage } from '../../../../i18n/LanguageProvider.tsx'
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
  const { ui } = useLanguage()
  return <ClassModal title={ui('Unsaved changes')} close={close}>
    <div className="v2-author">
      <p role="alert">{ui(changes.message)} {ui('Copy your changes before closing this window.')}</p>
      {changes.input !== undefined && <label className="field">{ui('Input')}
        <textarea data-initial readOnly rows={3} value={changes.input} />
      </label>}
      {changes.expected_output !== undefined && <label className="field">{ui('Expected output')}
        <textarea data-initial readOnly rows={3} value={changes.expected_output} />
      </label>}
      {changes.visibility && <p data-initial tabIndex={-1}>{ui('Visibility:')} {changes.visibility === 'PUBLIC' ? ui('Visible') : ui('Hidden')}</p>}
      <div className="v2-actions">
        <button type="button" className="button button-secondary" onClick={close}>{ui('Dismiss')}</button>
      </div>
    </div>
  </ClassModal>
}

type Props = {
  revision: string
  test: TestDraft
  api: V2Client
  close: () => void
  remove: () => void
  checking: boolean
  unavailable: string
  stale: (changes?: TestChanges) => void
  changed: (next: TestDraft) => void
  conflict: (locked: boolean, changes?: TestChanges) => void
}

export function TestEditor({ revision, test, api, close, remove, changed, conflict, checking, unavailable, stale }: Props) {
  const { ui } = useLanguage()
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
  const dirty = !!unsavedChanges(test, draft, '')
  function cancel() {
    if (busy) return
    if (!dirty) return close()
    ask({ title: 'Discard test edits?', message: 'Your unsaved test changes will be lost.',
      action: 'Discard changes', danger: true, accept: close })
  }
  return <><dialog className="test-editor" ref={dialog} aria-labelledby="test-editor-title"
    onCancel={e => { e.preventDefault(); cancel() }}>
    <fieldset className="v2-author" disabled={busy} aria-busy={busy}>
      <h2 id="test-editor-title">{ui('Edit test case')}</h2>
      <strong>{sourceLabel(test, ui)}</strong>
      {test.verified && <p>{ui('Saving changes clears verification and removes this test from the selection.')}</p>}
      <TestFields draft={draft} limit={testFieldLimit.gemini} update={value => { clear(); setDraft(value) }} />
      {checking && <p role="status">{ui('Checking the latest test version…')}</p>}
      {save && !blocked && <p>{ui('Save your changes, then review the saved test before verifying it.')}</p>}
      {error && <p className="field-error" role="alert">{ui(error)}</p>}
      <div className="v2-actions">
        <button type="button" className="text-link" onClick={cancel}>{ui('Cancel')}</button>
        <button type="button" className="button button-secondary" disabled={blocked || !save}
          onClick={() => submit('save')}>{ui('Save changes')}</button>
        <button type="button" className="button button-primary" disabled={blocked || !verify}
          onClick={() => ask({
            title: 'Verify test?', message: 'Confirm that the saved answer and visibility are correct.',
            action: 'Verify test', accept: () => submit('verify'),
          })}>{ui('Verify')}</button>
      </div>
      <button type="button" className="text-link author-delete" disabled={blocked || dirty}
        onClick={remove}>{ui('Delete')}</button>
    </fieldset>
  </dialog>{confirmation}</>
}
