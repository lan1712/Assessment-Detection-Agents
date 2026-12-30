import { useTimeZone } from '../../../../i18n/TimeZoneProvider.tsx'
import { useLanguage } from '../../../../i18n/LanguageProvider.tsx'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import type { V2Client } from '../../../../app/workspace.ts'
import type { RevisionDetail, RevisionSummary, TestDraft } from '../../../../shared/api/v2/types.ts'
import { ApiError, readbackError } from '../../../../shared/api/errors.ts'
import { useConfirmation } from '../../../../shared/components/Confirmation.tsx'
import { PageHeader } from '../../../../shared/components/PageHeader.tsx'
import { FeedbackState } from '../../../../shared/components/FeedbackState.tsx'
import { Panel } from '../../../../shared/components/Panel.tsx'
import { DataTable, type DataColumn } from '../../../../shared/components/DataTable.tsx'
import { WorkspaceIcon } from '../../../../shared/components/WorkspaceIcon.tsx'
import { initialFilters, RevisionLibrary } from './RevisionLibrary.tsx'
import { usePageActivity } from '../../../../shared/usePageActivity.ts'
import { ClassModal } from '../../../classes/ClassModal.tsx'
import { StudentPreview, SupportNote } from './AuthorPanels.tsx'
import { Draft } from './Draft.tsx'
import { DeliveryForm } from './DeliveryForm.tsx'
import { approvalIds, canEditTest, canReview, problemSupport, reviewHint, selectableTest, sourceLabel, unchangedSelection } from './model.ts'
import { revisionProgress } from './tabDraft.ts'
import { SavedDetails, SetupSteps } from './SetupSteps.tsx'
import { TestEditor, TestRecovery, type TestChanges } from './TestEditor.tsx'
import { ManualTests } from './ManualTests.tsx'
import { useAction, useList } from './requests.ts'
import './author.css'

type Props = { api: V2Client }

export default function Assignments({ api, create, userId }: Props & { create: boolean; userId: string }) {
  return <div className={create ? 'author-workspace' : undefined}>
    {create ? <Draft api={api} userId={userId} /> : <Library api={api} userId={userId} />}
  </div>
}

function Library({ api, userId }: Props & { userId: string }) {
  const { ui } = useLanguage()
  const [params] = useSearchParams()
  const { state } = useLocation()
  const [filters, setFilters] = useState(initialFilters)
  const { value, error, reload } = useList(api.listRevisions)
  useEffect(() => api.onRevisionsChange(reload), [api, reload])
  const id = params.get('revision')
  const [preview, showPreview] = useState('')
  const match = value?.find(row => row.revision_id === id)
  const details = params.get('view') === 'details'
  // Setup and review share the list pathname, so AppShell doesn't see a route change.
  useLayoutEffect(() => {
    if (!id) return
    document.getElementById('main-content')?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [id, details])
  return <>
    <PageHeader eyebrow={id ? ui('Lecturer workspace') : undefined} title={match?.title ?? ui('Assignments')}
      action={id ? <div className="author-buttons">
          {match && !details && <button type="button" className="button button-secondary" onClick={() => showPreview(id)}>{ui('Student preview')}</button>}
          <Link className="text-link" to="/lecturer/assignments" state={{ listKey: state?.listKey }}>{ui('All assignments')}</Link></div>
        : <Link className="button button-primary create-revision" to="/lecturer/assignments/new">
            <WorkspaceIcon name="plus" />{ui('Create assignment')}
          </Link>} />
    {!id ? <RevisionLibrary rows={value} error={error} filters={filters} setFilters={setFilters} reload={reload} />
      : error || (value && !match) ? <FeedbackState kind="error" title={ui('Assignments unavailable')}
          message={ui(error) || ui('Revision not found. Choose another revision from All assignments.')}
          action={{ label: ui('Refresh assignments'), onClick: reload }} />
      : !value || !match ? <FeedbackState kind="loading" title={ui('Loading assignments')} message={ui('Checking revisions and approval status…')} />
      : <ReadRevision key={match.revision_id + ':' + match.approved} api={api} userId={userId} summary={match}
          latest={!value.some(item => item.assessment_id === match.assessment_id && item.version > match.version)}
          details={details} reload={reload} preview={preview === id} closePreview={() => showPreview('')} />}
  </>
}

const testColumns = (ui: (text: string) => string, timeZone: string): DataColumn<TestDraft>[] => [
  { key: 'type', label: ui('Visibility'), render: t => ui(t.visibility === 'PUBLIC' ? 'Visible' : 'Hidden') },
  { key: 'input', label: ui('Input'), render: t => t.input.trim() ? <pre>{t.input}</pre> : <span className="field-error">{ui('Missing input')}</span> },
  { key: 'output', label: ui('Expected output'), render: t => t.expected_output.trim()
    ? <pre>{t.expected_output}</pre> : <span className="field-error">{ui('Missing expected output')}</span> },
  { key: 'verified', label: ui('Source / verification'), render: test => <div className="verification-info">
    <span className={test.verified ? 'case-verified' : 'case-unverified'}>{sourceLabel(test, ui)}</span>
    {test.verified && test.verified_by && <small>{ui('Verified by')} {test.verified_by}</small>}
    {test.verified && test.verified_at && <time dateTime={test.verified_at} title={test.verified_at}>
      {new Date(test.verified_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'long', timeZone })}
    </time>}
  </div> },
]

function useRevisionTests(api: V2Client, id: string) {
  // A write can finish after the GET settles but before React receives the list.
  // Keep only writes since this read started, scoped to this revision view.
  const [updates, setUpdates] = useState<Map<string, TestDraft>>()
  const read = useCallback((signal: AbortSignal) => {
    setUpdates(undefined)
    return api.listTests(id, signal)
  }, [api, id])
  const tests = useList(read)
  const activity = usePageActivity()
  const refresh = tests.reload
  useEffect(() => api.onTestsChange(id, refresh, next => {
    setUpdates(current => {
      if ((current?.get(next.id)?.version ?? 0) >= (next.version ?? 0)) return current
      return new Map(current).set(next.id, next)
    })
  }), [api, id, refresh])
  const value = useMemo(() => {
    if (!tests.value || !updates) return tests.value
    const rows = tests.value.tests.map(test => {
      const next = updates.get(test.id)
      return next && (next.version ?? 0) > (test.version ?? 0) ? next : test
    })
    return { ...tests.value, tests: rows }
  }, [tests.value, updates])
  useEffect(() => {
    if (tests.value?.state !== 'PROCESSING' || activity !== 'active') return
    const timer = window.setTimeout(refresh, 2500)
    return () => clearTimeout(timer)
  }, [tests.value, refresh, activity])
  return { ...tests, value }
}

type RevisionProps = Props & { row: RevisionDetail }

const revisionError = (cause: unknown) => readbackError(cause, 'revision')

function ReadRevision({ api, summary, userId, details, latest, reload, preview, closePreview }: Props & {
  preview: boolean; closePreview: () => void; latest: boolean; summary: RevisionSummary; userId: string; details: boolean; reload: () => void
}) {
  const { ui } = useLanguage()
  const read = useCallback((signal: AbortSignal) => api.getRevision(summary.revision_id, signal), [api, summary.revision_id])
  const { value, error, reload: retry } = useList(read, revisionError)
  if (error) return <FeedbackState kind="error" title={ui('Revision unavailable')} message={ui(error)}
    action={{ label: ui('Retry'), onClick: retry }} />
  if (!value) return <FeedbackState kind="loading" title={ui('Loading revision')} message={ui('Reading the saved assignment.')} />
  return details ? <RevisionDetails api={api} row={value} />
    : <div className="author-workspace"><Revision latest={latest} api={api} userId={userId} row={value}
      preview={preview} closePreview={closePreview} reload={reload} /></div>
}

function RevisionDetails({ api, row }: RevisionProps) {
  const { state } = useLocation()
  const { zone } = useTimeZone()
  const { ui } = useLanguage()
  const id = row.revision_id
  const { value, error, reload } = useRevisionTests(api, id)
  const rows = value?.tests ?? []
  const publicCount = rows.filter(t => t.visibility === 'PUBLIC').length
  return <>
    <div className="setup-actions">
      <strong>{ui('Revision v')}{row.version} · {id.slice(-6)} · {row.approved ? ui('Approved') : ui('Draft')}</strong>
      <Link className="text-link" state={{ listKey: state?.listKey }} to={'?revision=' + id}>{ui('Open assignment setup')}</Link>
    </div>
    <SavedDetails revision={row} step={3} />
    <Panel title={row.approved ? ui('Approved test cases') : ui('Draft test cases')} className="setup-summary"
      description={value && value.state !== 'PROCESSING'
        ? publicCount + ' ' + ui('Public') + ' · ' + (rows.length - publicCount) + ' ' + ui('Hidden') : undefined}
      action={<button className="text-link" onClick={reload}>{ui('Refresh tests')}</button>}>
      {error ? <p role="alert">{ui(error)}</p>
        : !value || value.state === 'PROCESSING' ? <p role="status">{value ? ui('Generating tests…') : ui('Loading tests…')}</p>
        : <>
          {value.state === 'FAILED' && <p role="alert">{ui('Test generation failed. Showing the saved cases.')}</p>}
          <DataTable rows={rows} getRowKey={t => t.id} columns={testColumns(ui, zone)}
            emptyTitle={ui('No tests returned')} emptyMessage={ui('Check the test cases in assignment setup.')} />
        </>}
    </Panel>
  </>
}

function Revision({ api, userId, row, reload, latest, preview, closePreview }: RevisionProps & {
  preview: boolean; closePreview: () => void; latest: boolean; userId: string; reload: () => void }) {
  const { zone } = useTimeZone()
  const { ui } = useLanguage()
  const id = row.revision_id
  const [store] = useState(() => revisionProgress(userId, id))
  const [saved] = useState(store.read)
  const [step, setStep] = useState(saved?.step ?? (row.approved ? 3 : 2))
  const [storageFailed, setStorageFailed] = useState(false)
  const tests = useRevisionTests(api, id)
  const { ask, dialog } = useConfirmation(tests.value)
  const [ids, select] = useState<string[]>(row.approved ? [] : saved?.ids ?? [])
  const [editing, edit] = useState<TestDraft>()
  const [recovery, recover] = useState<TestChanges>()
  const [locked, lock] = useState(!latest)
  const [notice, notify] = useState('')
  const [filter, setFilter] = useState('all')
  const [panel, setPanel] = useState<'manual' | 'generate'>()
  const [viewId, view] = useState('')
  const preflight = useRef<AbortController | null>(null)
  useLayoutEffect(() => () => preflight.current?.abort(), [])
  const [count, setCount] = useState(4)
  const [generating, setGenerating] = useState<'Gemini' | 'Mock'>()
  const { busy, error, run, clear } = useAction()
  const state = tests.value?.state
  const refresh = tests.reload
  const rows = tests.value?.tests ?? []
  const remaining = Math.max(0, 10 - rows.length)
  const quantity = Math.min(count, remaining)
  const statement = row.statement.trim()
  const support = problemSupport(statement)
  const verified = rows.filter(selectableTest)
  const inspecting = viewId && rows.find(t => t.id === viewId)
  const filtered = filter === 'selected' ? rows.filter(t => ids.includes(t.id))
    : filter === 'unverified' ? rows.filter(t => !t.verified) : rows
  function generate(provider: 'Gemini' | 'Mock') {
    if (!canManage || !Number.isInteger(quantity) || quantity < 1 || busy) return
    setPanel(undefined)
    setFilter('all')
    const start = () => void run(async () => {
      notify('')
      setGenerating(provider)
      try {
        await api.generateTests(id, { count: quantity }, crypto.randomUUID(), provider === 'Gemini' ? statement : undefined)
      } finally {
        setGenerating(undefined)
      }
    })
    if (provider === 'Mock') return start()
    if (statement) ask({
      title: 'Send statement to Gemini?',
      message: 'Confirm this synthetic statement contains no personal data, solutions or hidden tests. Gemini will use free quota to propose unverified tests.',
      preview: statement, action: 'Send to Gemini', accept: start,
    })
  }
  const selected = row.approved ? rows : rows.filter(t => ids.includes(t.id))
  const ready = row.approved || (!locked && canReview(state, rows, ids))
  const editable = !locked && !row.approved && state === 'DONE'
  const canManage = !locked && !row.approved && (state === 'DONE' || state === 'FAILED')
  const checking = !tests.error && (!state || state === 'PROCESSING')
  const target = editing && rows.find(test => test.id === editing.id)
  const unavailable = !editing || checking ? ''
    : !editable ? 'Cannot check this test. Refresh the test list before editing.'
    : !target ? 'This test was removed from the draft.'
    : target.version !== editing.version || !canEditTest(target, false) ? 'This test changed. Review the latest version.'
    : ''
  const verificationAvailable = editable && rows.some(t => canEditTest(t, false))
  function conflict(immutable: boolean, changes?: TestChanges) {
    edit(undefined)
    lock(immutable)
    recover(changes)
    notify(immutable || changes ? '' : 'A test changed in another session. Review the refreshed answers before verifying.')
    resetTests()
  }
  const review = step === 3
  const customBlocked = support === 'draft' && !verified.some(t => t.visibility === 'PUBLIC')
  const stale = !row.approved && state === 'DONE' && (selected.length !== ids.length || selected.some(t => !selectableTest(t)))
  useEffect(() => {
    setStorageFailed(!store.save({ step, ids }))
  }, [store, step, ids])
  function go(next: number) {
    if (busy || (next === 3 && !ready)) return
    clear()
    notify('')
    setStep(next)
  }
  function resetTests() { select([]); setFilter('all'); setStep(2); refresh() }
  function remove(t: TestDraft) {
    if (busy || !canManage) return
    ask({
      title: 'Delete draft test?', message: 'This test will be removed from the draft and its selection.',
      preview: t.input, action: 'Delete test', danger: true, accept: () => {
        edit(undefined)
        view('')
        notify('')
        void run(async () => {
          await api.dropTest(id, t.id)
          select(current => current.filter(value => value !== t.id))
        })
      },
    })
  }
  return <>
    {dialog}
    {preview && <StudentPreview title={row.title} languages={row.languages} statement={row.statement}
      format={row.format} close={closePreview} examples={row.approved && state === 'DONE'
        ? rows.filter(t => t.visibility === 'PUBLIC').map(({ input, expected_output }) => ({ input, expected_output })) : undefined} />}
    <SetupSteps step={step} limit={ready ? 3 : 2} busy={busy} go={go} />
    {storageFailed && <p role="status">{ui('This tab cannot store your progress. After reloading, recheck the test selection.')}</p>}
    {review && <h2 className="setup-review">{ui('Review')}</h2>}
    {step !== 2 && <div className={review ? 'review-grid' : undefined}><SavedDetails revision={row} step={step} /></div>}
    {step >= 2 && support !== 'delivery' && <SupportNote statement={statement} />}
    {step >= 2 && <Panel className="case-list" title={(review ? ui('Selected tests · v') : ui('Test cases · v')) + row.version + ' · ' + ui(row.approved ? 'Approved' : 'Draft')}
      description={row.approved ? ui('Approved tests are locked.') : review ? ui('Check the selected tests before locking this revision.') : ui('Select up to 10 verified tests, including at least one visible to students.')}
      action={<button type="button" disabled={busy} className="text-link" onClick={resetTests}>{ui('Refresh tests')}</button>}>
      {locked && !row.approved && <p role="alert">{ui('This revision is read-only.')} <button type="button"
        className="text-link" onClick={reload}>{ui('Reload assignments')}</button></p>}
      {notice && <p className="case-notice" role="status">{ui(notice)}</p>}
      {editable && !review && rows.some(t => t.origin === 'GEMINI' && !t.version) &&
        <p className="setup-note">{ui('Gemini tests without a version are read-only until the server supports verification.')}</p>}
      <fieldset className="v2-author" disabled={busy}>
        {error && !panel && <p className="field-error" role="alert">{ui(error)} <button type="button" className="text-link" onClick={reload}>{ui('Refresh assignments')}</button></p>}
        {tests.error ? <p role="alert">{ui(tests.error)}</p>
          : !state || state === 'PROCESSING' ? <p role="status">{state ? ui('Generating tests…') : ui('Loading tests…')}</p>
          : <>
            {state === 'FAILED' && <p role="alert">{ui('Test generation failed. Check the test set before generating again.')}</p>}
            {(stale || (review && !locked && !ready)) && <p role="alert">{ui('The selection is no longer valid. Refresh tests and select verified cases again.')}</p>}
            {!review && !row.approved && <div className="case-tools">
              <select className="test-filter" aria-label={ui('Filter test cases')} value={filter} onChange={event => setFilter(event.target.value)}>
                <option value="all">{ui('All tests')} ({rows.length})</option>
                <option value="unverified">{ui('Unverified')} ({rows.filter(t => !t.verified).length})</option>
                <option value="selected">{ui('Selected')} ({selected.length})</option>
              </select>
              {verified.length > 0 && <button type="button" className="text-link"
                disabled={!editable || verified.length > 10 || verified.every(t => ids.includes(t.id))}
                onClick={() => select(verified.map(t => t.id))}>{ui('Select all verified tests')}</button>}
              {remaining === 0 ? <p role="status">{ui('Draft full. Delete a test to add more.')}</p>
                : <div className="author-buttons">
                  <button type="button" className="button button-secondary" disabled={!editable}
                    onClick={() => { clear(); setPanel('manual') }}>{ui('Add test')}</button>
                  <button type="button" className="button button-secondary" disabled={!canManage}
                    onClick={() => { clear(); setPanel('generate') }}>{ui('Generate tests')}</button>
                </div>}
            </div>}
            {generating && <p role="status">{ui('Generating tests with')} {ui(generating)}…</p>}
            <DataTable rows={review ? selected : filtered} getRowKey={r => r.id}
              emptyTitle={rows.length ? ui('No matching tests') : ui('No tests yet')}
              emptyMessage={rows.length ? ui('Choose another filter.') : ui('Enter a test manually or generate tests.')}
              columns={[
                ...testColumns(ui, zone),
                { key: 'action', label: ui('Selection'), render: t => <div className="v2-actions">
                  {row.approved ? ui('Approved') : review ? ui('Selected') : <label>
                    <input type="checkbox" disabled={!editable || !selectableTest(t) || (!ids.includes(t.id) && ids.length >= 10)}
                      checked={ids.includes(t.id)}
                      onChange={e => select(e.target.checked ? [...ids, t.id] : ids.filter(i => i !== t.id))} /> {ui('Select')}
                  </label>}
                  {!review && editable && canEditTest(t, row.approved)
                    ? <button type="button" className="text-link" onClick={() => { clear(); notify(''); edit(t) }}>
                        {t.verified ? ui('Edit') : ui('Edit / Verify')}
                      </button>
                    : <button type="button" className="text-link" onClick={() => view(t.id)}>{ui('View')}</button>}
                </div> },
              ]} />
            {state === 'DONE' && <div className="case-count" role="status">
              <strong>{selected.length} {ui('/ 10 selected ·')} {selected.filter(t => t.visibility === 'PUBLIC').length} {ui('Public')}</strong>
              {!review && !row.approved && !stale && <span>{ui(customBlocked
                ? verificationAvailable ? 'Check the answer and verify at least one test marked Visible.' : 'A verified public test is missing.'
                : reviewHint(rows, ids, verificationAvailable))}</span>}
            </div>}
          </>}
      </fieldset>
    </Panel>}
    <div className="setup-actions">
      {step > 0 && <button type="button" disabled={busy} className="button button-secondary" onClick={() => go(step - 1)}>{ui('Back')}</button>}
      {review && !row.approved && <button type="button" className="button button-primary" disabled={busy || !ready || state !== 'DONE'} onClick={() => ask({
        title: 'Approve tests?', message: ui('Approving the selection locks revision v') + row.version + '. ' + ui('You will no longer be able to edit its tests.'),
        action: 'Approve tests', accept: () => void run(async () => {
          let submitted = false
          try {
            const controller = new AbortController()
            preflight.current = controller
            const current = await api.listTests(id, controller.signal)
            if (controller.signal.aborted) return
            if (current.state !== 'DONE' || !unchangedSelection(selected, current.tests)) return conflict(false)
            const test_ids = approvalIds(current.tests, ids)
            submitted = true
            await api.approveTests(id, { test_ids }, crypto.randomUUID())
          } catch (cause) {
            if (cause instanceof ApiError && (cause.code === 'IMMUTABLE' || cause.code === 'STALE_PREVIEW')) return conflict(true)
            if (cause instanceof ApiError && cause.code === 'STALE_TEST') return conflict(false)
            if (submitted && (!(cause instanceof ApiError) || !cause.status || cause.status === 408 || cause.status >= 500)) {
              // A lost POST response does not establish that the revision is still writable.
              lock(true)
              notify('Could not confirm approval. Reload assignments to check the saved status.')
              return
            }
            throw cause
          }
          lock(true)
        }),
      })}>{ui('Approve selected (')}{selected.length})</button>}
      {!review && <button type="button" className="button button-primary" disabled={busy || (step === 2 && !ready)}
        onClick={() => go(step + 1)}>{ui('Next:')} {ui(['Rubric', 'Test cases', 'Review'][step])}</button>}
    </div>
    {panel === 'manual' && <ManualTests sample={support !== 'draft'} busy={busy}
      error={error} disabled={busy || !editable || !remaining} close={() => { clear(); setPanel(undefined) }}
      save={(data, key, reset) => {
        void run(async () => {
          const result = await api.createManualTest(id, data, key)
          if (result.verified) select(current => [...new Set([...current, result.id])])
          notify(result.verified ? 'Verified test selected.' : 'Saved without verification. This manual test cannot be selected.')
          setFilter('all')
          reset()
          setPanel(undefined)
        })
      }} />}
    {panel === 'generate' && <ClassModal title={ui('Generate tests')} close={() => setPanel(undefined)}>
      <div className="author-generate">
        <label className="field">{ui('Number of tests')}<input type="number" min={1} max={remaining} required value={quantity || ''}
          onChange={e => setCount(Number(e.target.value))} /></label>
        <p>{ui('Gemini proposes unverified tests. Check both input and expected output.')}</p>
        <button type="button" className="button button-primary" disabled={!canManage || !statement || !Number.isInteger(quantity) || quantity < 1}
          onClick={() => generate('Gemini')}>{ui('Generate with Gemini')}</button>
        <button type="button" className="button button-secondary" disabled={!canManage || support === 'draft' || !Number.isInteger(quantity) || quantity < 1}
          onClick={() => generate('Mock')}>{ui('Generate Mock tests')}</button>
        {support === 'draft' && <SupportNote statement={statement} />}
      </div>
    </ClassModal>}
    {inspecting && <ClassModal title={ui('Test cases')} close={() => view('')}>
      <div className="author-generate">
        <strong>{sourceLabel(inspecting, ui)} · {ui(inspecting.visibility === 'PUBLIC' ? 'Public' : 'Hidden')}</strong>
        <strong>{ui('Input')}</strong><pre>{inspecting.input.trim() ? inspecting.input : ui('Missing input')}</pre>
        <strong>{ui('Expected output')}</strong><pre>{inspecting.expected_output.trim() ? inspecting.expected_output : ui('Missing expected output')}</pre>
        {canManage && !review && <button type="button" className="text-link author-delete" onClick={() => remove(inspecting)}>{ui('Delete')}</button>}
      </div>
    </ClassModal>}
    {recovery && <TestRecovery changes={recovery} close={() => recover(undefined)} />}
    {editing && !review && <TestEditor key={editing.id + '-' + editing.version}
      revision={id} test={editing} remove={() => remove(editing)} api={api} conflict={conflict}
      checking={checking} unavailable={unavailable} stale={changes => {
        edit(undefined)
        select(current => current.filter(value => value !== editing.id))
        if (changes) recover(changes)
        else notify(unavailable)
      }}
      close={() => edit(undefined)} changed={next => {
        select(current => current.filter(value => value !== next.id))
        edit(next.verified ? undefined : next)
        notify(next.verified ? 'Answer verified. Select the test to include it in Review.' : 'Changes saved. Review the answer before verifying.')
      }} />}
    {review && row.approved && <DeliveryForm api={api} revision={id} title={row.title + ' · v' + row.version} />}
  </>
}
