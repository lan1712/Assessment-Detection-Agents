import { useTimeZone } from '../../../../i18n/TimeZoneProvider.tsx'
import { useLanguage } from '../../../../i18n/LanguageProvider.tsx'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import type { V2Client } from '../../../../app/workspace.ts'
import type { RevisionDetail, RevisionSummary, TestDraft } from '../../../../shared/api/v2/types.ts'
import { ApiError, readbackError } from '../../../../shared/api/errors.ts'
import { useConfirmation } from '../../../../shared/components/Confirmation.tsx'
import { PageHeader } from '../../../../shared/components/PageHeader.tsx'
import { FeedbackState } from '../../../../shared/components/FeedbackState.tsx'
import { Panel } from '../../../../shared/components/Panel.tsx'
import { DataTable, type DataColumn } from '../../../../shared/components/DataTable.tsx'
import { normalize } from '../../../../shared/normalize.ts'
import { usePageActivity } from '../../../../shared/usePageActivity.ts'
import { Draft } from './Draft.tsx'
import { DeliveryForm } from './DeliveryForm.tsx'
import { approvalIds, canEditTest, canReview, problemSupport, reviewHint, sourceLabel } from './model.ts'
import { revisionProgress } from './tabDraft.ts'
import { SavedDetails, SetupSteps } from './SetupSteps.tsx'
import { TestEditor, TestRecovery, type TestChanges } from './TestEditor.tsx'
import { ManualTests } from './ManualTests.tsx'
import { useAction, useList } from './requests.ts'
import './author.css'

type Props = { api: V2Client }

export default function Assignments({ api, create, userId }: Props & { create: boolean; userId: string }) {
  return create ? <Draft api={api} userId={userId} /> : <Library api={api} userId={userId} />
}

function Library({ api, userId }: Props & { userId: string }) {
  const { ui } = useLanguage()
  const [params] = useSearchParams()
  const [search, setSearch] = useState('')
  const { value, error, reload } = useList(api.listRevisions)
  useEffect(() => api.onRevisionsChange(reload), [api, reload])
  const id = params.get('revision')
  const match = value?.find(row => row.revision_id === id)
  const rows = value?.filter(r => normalize(r.title).includes(normalize(search)))
  return <>
    <PageHeader eyebrow={ui('Lecturer workspace')} title={match?.title ?? ui('Assignments')}
      action={id ? <Link className="text-link" to="/lecturer/assignments">{ui('All assignments')}</Link>
        : <Link className="button button-primary" to="/lecturer/assignments/new">{ui('Create assignment')}</Link>} />
    {error || (id && value && !match) ? <FeedbackState kind="error" title={ui('Assignments unavailable')}
        message={ui(error) || ui('Revision not found. Choose another revision from All assignments.')}
        action={{ label: ui('Refresh assignments'), onClick: reload }} />
      : !rows ? <FeedbackState kind="loading" title={ui('Loading assignments')} message={ui('Checking revisions and approval status…')} />
      : match ? <ReadRevision key={match.revision_id + ':' + match.approved} api={api} userId={userId} summary={match}
          latest={!value?.some(item => item.assessment_id === match.assessment_id && item.version > match.version)}
          details={params.get('view') === 'details'} reload={reload} />
      : <Panel title={ui('Assignment library')} action={<button className="text-link" onClick={reload}>{ui('Refresh assignments')}</button>}>
          <label className="field">{ui('Search assignments')}<input type="search" value={search} onChange={e => setSearch(e.target.value)} /></label>
          {search && <button className="text-link" onClick={() => setSearch('')}>{ui('Clear search')}</button>}
          <DataTable rows={rows} getRowKey={r => r.revision_id}
            emptyTitle={search ? ui('No matches') : ui('No assignments yet')} emptyMessage={search ? ui('Try another title.') : ui('Create a draft to get started.')}
            columns={[
              { key: 'title', label: ui('Title'), render: r => <Link className="text-link" to={'?revision=' + r.revision_id}>{r.title}</Link> },
              { key: 'version', label: ui('Revision'), render: r => 'v' + r.version + ' · ' + r.revision_id.slice(-6) },
              { key: 'state', label: ui('Tests'), render: r => ui(r.approved ? 'Approved' : 'Draft') },
              { key: 'details', label: ui('Review'), render: r => <Link className="text-link"
                to={'?revision=' + r.revision_id + '&view=details'}>{ui('View details')}</Link> },
            ]} />
        </Panel>}
  </>
}

const testColumns = (ui: (text: string) => string, timeZone: string): DataColumn<TestDraft>[] => [
  { key: 'type', label: ui('Visibility'), render: t => ui(t.visibility === 'PUBLIC' ? 'Visible' : 'Hidden') },
  { key: 'input', label: ui('Input'), render: t => <pre>{t.input}</pre> },
  { key: 'output', label: ui('Expected output'), render: t => <pre>{t.expected_output}</pre> },
  { key: 'verified', label: ui('Source / verification'), render: test => <div className="verification-info">
    <span>{sourceLabel(test, ui)}</span>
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

function ReadRevision({ api, summary, userId, details, latest, reload }: Props & {
  latest: boolean; summary: RevisionSummary; userId: string; details: boolean; reload: () => void
}) {
  const { ui } = useLanguage()
  const read = useCallback((signal: AbortSignal) => api.getRevision(summary.revision_id, signal), [api, summary.revision_id])
  const { value, error, reload: retry } = useList(read, revisionError)
  if (error) return <FeedbackState kind="error" title={ui('Revision unavailable')} message={ui(error)}
    action={{ label: ui('Retry'), onClick: retry }} />
  if (!value) return <FeedbackState kind="loading" title={ui('Loading revision')} message={ui('Reading the saved assignment.')} />
  return details ? <RevisionDetails api={api} row={value} />
    : <Revision latest={latest} api={api} userId={userId} row={value} reload={reload} />
}

function RevisionDetails({ api, row }: RevisionProps) {
  const { zone } = useTimeZone()
  const { ui } = useLanguage()
  const id = row.revision_id
  const { value, error, reload } = useRevisionTests(api, id)
  const rows = value?.tests ?? []
  const publicCount = rows.filter(t => t.visibility === 'PUBLIC').length
  return <>
    <div className="setup-actions">
      <strong>{ui('Revision v')}{row.version} · {id.slice(-6)} · {row.approved ? ui('Approved') : ui('Draft')}</strong>
      <Link className="text-link" to={'?revision=' + id}>{ui('Open assignment setup')}</Link>
    </div>
    <SavedDetails revision={row} step={3} />
    <Panel title={row.approved ? ui('Approved test cases') : ui('Draft test cases')} className="setup-summary"
      description={value && value.state !== 'PROCESSING'
        ? publicCount + ' public · ' + (rows.length - publicCount) + ' hidden' : undefined}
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

function Revision({ api, userId, row, reload, latest }: RevisionProps & { latest: boolean; userId: string; reload: () => void }) {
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
  const verified = rows.filter(test => test.verified)
  function generate(provider: 'Gemini' | 'Mock') {
    if (!Number.isInteger(quantity) || quantity < 1 || busy) return
    const start = () => void run(async () => {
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
  const stale = !row.approved && state === 'DONE' && (selected.length !== ids.length || selected.some(t => !t.verified))
  useEffect(() => {
    setStorageFailed(!store.save({ step, ids }))
  }, [store, step, ids])
  function go(next: number) {
    if (busy || (next === 3 && !ready)) return
    clear()
    notify('')
    setStep(next)
  }
  function resetTests() { select([]); setStep(2); refresh() }
  return <>
    {dialog}
    <SetupSteps step={step} limit={ready ? 3 : 2} busy={busy} go={go} />
    {storageFailed && <p role="status">{ui('This tab cannot store your progress. After reloading, recheck the test selection.')}</p>}
    {review && <h2 className="setup-review">{ui('Review')}</h2>}
    {step !== 2 && <SavedDetails revision={row} step={step} />}
    {step >= 2 && <Panel title={(review ? ui('Selected tests · v') : ui('Test cases · v')) + row.version + ' · ' + ui(row.approved ? 'Approved' : 'Draft')}
      description={row.approved ? ui('Approved tests are locked.') : review ? ui('Check the selected tests before locking this revision.') : ui('Select up to 10 verified tests, including at least one visible to students.')}
      action={<button type="button" disabled={busy} className="text-link" onClick={resetTests}>{ui('Refresh tests')}</button>}>
      {locked && !row.approved && <p role="alert">{ui('This revision is read-only.')} <button type="button"
        className="text-link" onClick={reload}>{ui('Reload assignments')}</button></p>}
      {notice && <p role="status">{ui(notice)}</p>}
      {editable && !review && rows.some(t => t.origin === 'GEMINI' && !t.version) &&
        <p className="setup-note">{ui('Gemini tests without a version are read-only until the server supports verification.')}</p>}
      <fieldset className="v2-author" disabled={busy || locked}>
        {!review && !row.approved && remaining > 0 && <ManualTests sample={support !== 'draft'}
          disabled={busy || state !== 'DONE'} save={(data, key, reset) => {
            void run(async () => {
              const result = await api.createManualTest(id, data, key)
              if (result.verified) select(current => [...new Set([...current, result.id])])
              reset()
            })
          }} />}
        {error && <p className="field-error" role="alert">{ui(error)} <button type="button" className="text-link" onClick={reload}>{ui('Refresh assignments')}</button></p>}
        {tests.error ? <p role="alert">{ui(tests.error)}</p>
          : !state || state === 'PROCESSING' ? <p role="status">{state ? ui('Generating tests…') : ui('Loading tests…')}</p>
          : <>
            {state === 'FAILED' && <p role="alert">{ui('Test generation failed. Check the test set before generating again.')}</p>}
            {(stale || (review && !ready)) && <p role="alert">{ui('The selection is no longer valid. Refresh tests and select verified cases again.')}</p>}
            {!review && !row.approved && (remaining === 0
              ? <p role="status">{ui('Draft full. Delete a test to add more.')}</p>
              : <>
                <div className="v2-actions">
                  <label className="field">{ui('Number of tests')}<input type="number" min={1} max={remaining} required value={quantity || ''}
                    onChange={e => setCount(Number(e.target.value))} /></label>
                  <button type="button" className="button button-secondary" disabled={support === 'draft' || !Number.isInteger(quantity) || quantity < 1}
                    onClick={() => generate('Mock')}>{ui('Generate Mock tests')}</button>
                  <button type="button" className="button button-secondary" disabled={!statement || !Number.isInteger(quantity) || quantity < 1}
                    onClick={() => generate('Gemini')}>{ui('Generate with Gemini')}</button>
                </div>
                {!statement && <p>{ui('Gemini requires the saved statement. Refresh the revision.')}</p>}
                {generating && <p role="status">{ui('Generating tests with')} {ui(generating)}…</p>}
              </>)}
            <DataTable rows={review ? selected : rows} getRowKey={r => r.id} emptyTitle={ui('No tests yet')}
              emptyMessage={support === 'draft' ? ui('Only draft proposals are available for this statement.') : ui('Enter a test manually or generate tests.')}
              columns={[
                ...testColumns(ui, zone),
                { key: 'action', label: ui('Selection'), render: t => row.approved ? ui('Approved') : review ? ui('Selected') : <div className="v2-actions">
                  <label><input type="checkbox" disabled={!t.verified || (!ids.includes(t.id) && ids.length >= 10)} checked={ids.includes(t.id)}
                    onChange={e => select(e.target.checked ? [...ids, t.id] : ids.filter(i => i !== t.id))} /> {ui('Select')}</label>
                  {editable && canEditTest(t, row.approved) &&
                    <button type="button" className="text-link" onClick={() => { clear(); notify(''); edit(t) }}>
                      {t.verified ? ui('Edit') : ui('Edit / Verify')}
                    </button>}
                  <button type="button" className="text-link" onClick={() => ask({
                    title: 'Delete draft test?', message: 'This test will be removed from the draft and its selection.',
                    preview: t.input, action: 'Delete test', danger: true, accept: () => void run(async () => {
                      await api.dropTest(id, t.id)
                      select(current => current.filter(value => value !== t.id))
                    }),
                  })}>{ui('Delete')}</button>
                </div> },
              ]} />
            {!review && !row.approved && state === 'DONE' && (support !== 'draft' || verificationAvailable || verified.length > 0) && !stale && <div className="v2-actions">
              {verified.length > 0 && <button type="button" className="button button-secondary"
                disabled={verified.length > 10 || verified.every(t => ids.includes(t.id))}
                onClick={() => select(verified.map(t => t.id))}>{ui('Select all verified tests')}</button>}
              <p role="status">{selected.length} {ui('/ 10 selected ·')} {ui(reviewHint(rows, ids, verificationAvailable))}</p>
            </div>}
            {review && !row.approved && <button type="button" className="button button-primary" disabled={!ready || state !== 'DONE'} onClick={() => ask({
              title: 'Approve tests?', message: ui('Approving the selection locks revision v') + row.version + '. ' + ui('You will no longer be able to edit its tests.'),
              action: 'Approve tests', accept: () => void run(async () => {
                try {
                  await api.approveTests(id, { test_ids: approvalIds(rows, ids) }, crypto.randomUUID())
                } catch (cause) {
                  if (cause instanceof ApiError && cause.code === 'IMMUTABLE') return conflict(true)
                  if (cause instanceof ApiError && cause.code === 'STALE_TEST') return conflict(false)
                  throw cause
                }
                lock(true)
              }),
            })}>{ui('Approve selected (')}{selected.length})</button>}
          </>}
      </fieldset>
    </Panel>}
    <div className="setup-actions">
      {step > 0 && <button type="button" disabled={busy} className="button button-secondary" onClick={() => go(step - 1)}>{ui('Back')}</button>}
      {!review && <button type="button" className="button button-primary" disabled={busy || (step === 2 && !ready)}
        onClick={() => go(step + 1)}>{ui('Next:')} {ui(['Rubric', 'Test cases', 'Review'][step])}</button>}
    </div>
    {recovery && <TestRecovery changes={recovery} close={() => recover(undefined)} />}
    {editing && !review && <TestEditor key={editing.id + '-' + editing.version}
      revision={id} test={editing} api={api} conflict={conflict}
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
