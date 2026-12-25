import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import type { V2Client } from '../../../../app/workspace.ts'
import type { RevisionDetail, RevisionSummary, TestDraft } from '../../../../shared/api/v2/types.ts'
import { ApiError, readbackError } from '../../../../shared/api/errors.ts'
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
import { TestEditor } from './TestEditor.tsx'
import { ManualTests } from './ManualTests.tsx'
import { useAction, useList } from './requests.ts'
import './author.css'

type Props = { api: V2Client }

export default function Assignments({ api, create, userId }: Props & { create: boolean; userId: string }) {
  return create ? <Draft api={api} userId={userId} /> : <Library api={api} userId={userId} />
}

function Library({ api, userId }: Props & { userId: string }) {
  const [params] = useSearchParams()
  const [search, setSearch] = useState('')
  const { value, error, reload } = useList(api.listRevisions)
  const id = params.get('revision')
  const match = value?.find(row => row.revision_id === id)
  const rows = value?.filter(r => normalize(r.title).includes(normalize(search)))
  return <>
    <PageHeader eyebrow="Lecturer workspace" title={match?.title ?? 'Assignments'}
      action={id ? <Link className="text-link" to="/lecturer/assignments">All assignments</Link>
        : <Link className="button button-primary" to="/lecturer/assignments/new">Create assignment</Link>} />
    {error || (id && value && !match) ? <FeedbackState kind="error" title="Assignments unavailable"
        message={error || 'Revision not found. Choose another revision from All assignments.'}
        action={{ label: 'Refresh assignments', onClick: reload }} />
      : !rows ? <FeedbackState kind="loading" title="Loading assignments" message="Checking revisions and approval status…" />
      : match ? <ReadRevision key={match.revision_id + ':' + match.approved} api={api} userId={userId} summary={match}
          latest={!value?.some(item => item.assessment_id === match.assessment_id && item.version > match.version)}
          details={params.get('view') === 'details'} reload={reload} />
      : <Panel title="Assignment library" action={<button className="text-link" onClick={reload}>Refresh assignments</button>}>
          <label className="field">Search assignments<input type="search" value={search} onChange={e => setSearch(e.target.value)} /></label>
          {search && <button className="text-link" onClick={() => setSearch('')}>Clear search</button>}
          <DataTable rows={rows} getRowKey={r => r.revision_id}
            emptyTitle={search ? 'No matches' : 'No assignments yet'} emptyMessage={search ? 'Try another title.' : 'Create a draft to get started.'}
            columns={[
              { key: 'title', label: 'Title', render: r => <Link className="text-link" to={'?revision=' + r.revision_id}>{r.title}</Link> },
              { key: 'version', label: 'Revision', render: r => 'v' + r.version + ' · ' + r.revision_id.slice(-6) },
              { key: 'state', label: 'Tests', render: r => r.approved ? 'Approved' : 'Draft' },
              { key: 'details', label: 'Review', render: r => <Link className="text-link"
                to={'?revision=' + r.revision_id + '&view=details'}>View details</Link> },
            ]} />
        </Panel>}
  </>
}

const testColumns: DataColumn<TestDraft>[] = [
  { key: 'type', label: 'Visibility', render: t => t.visibility === 'PUBLIC' ? 'Visible' : 'Hidden' },
  { key: 'input', label: 'Input', render: t => <pre>{t.input}</pre> },
  { key: 'output', label: 'Expected output', render: t => <pre>{t.expected_output}</pre> },
  { key: 'verified', label: 'Source / verification', render: test => <div className="verification-info">
    <span>{sourceLabel(test)}</span>
    {test.verified && test.verified_by && <small>Verified by {test.verified_by}</small>}
    {test.verified && test.verified_at && <time dateTime={test.verified_at} title={test.verified_at}>
      {new Date(test.verified_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'long' })}
    </time>}
  </div> },
]

function useRevisionTests(api: V2Client, id: string) {
  const read = useCallback((signal: AbortSignal) => api.listTests(id, signal), [api, id])
  const tests = useList(read)
  const activity = usePageActivity()
  const refresh = tests.reload
  useEffect(() => {
    if (tests.value?.state !== 'PROCESSING' || activity !== 'active') return
    const timer = window.setTimeout(refresh, 2500)
    return () => clearTimeout(timer)
  }, [tests.value, refresh, activity])
  return tests
}

type RevisionProps = Props & { row: RevisionDetail }

const revisionError = (cause: unknown) => readbackError(cause, 'revision')

function ReadRevision({ api, summary, userId, details, latest, reload }: Props & {
  latest: boolean; summary: RevisionSummary; userId: string; details: boolean; reload: () => void
}) {
  const read = useCallback((signal: AbortSignal) => api.getRevision(summary.revision_id, signal), [api, summary.revision_id])
  const { value, error, reload: retry } = useList(read, revisionError)
  if (error) return <FeedbackState kind="error" title="Revision unavailable" message={error}
    action={{ label: 'Retry', onClick: retry }} />
  if (!value) return <FeedbackState kind="loading" title="Loading revision" message="Reading the saved assignment." />
  return details ? <RevisionDetails api={api} row={value} />
    : <Revision latest={latest} api={api} userId={userId} row={value} reload={reload} />
}

function RevisionDetails({ api, row }: RevisionProps) {
  const id = row.revision_id
  const { value, error, reload } = useRevisionTests(api, id)
  const rows = value?.tests ?? []
  const publicCount = rows.filter(t => t.visibility === 'PUBLIC').length
  return <>
    <div className="setup-actions">
      <strong>Revision v{row.version} · {id.slice(-6)} · {row.approved ? 'Approved' : 'Draft'}</strong>
      <Link className="text-link" to={'?revision=' + id}>Open assignment setup</Link>
    </div>
    <SavedDetails revision={row} step={3} />
    <Panel title={row.approved ? 'Approved test cases' : 'Draft test cases'} className="setup-summary"
      description={value && value.state !== 'PROCESSING'
        ? publicCount + ' public · ' + (rows.length - publicCount) + ' hidden' : undefined}
      action={<button className="text-link" onClick={reload}>Refresh tests</button>}>
      {error ? <p role="alert">{error}</p>
        : !value || value.state === 'PROCESSING' ? <p role="status">{value ? 'Generating tests…' : 'Loading tests…'}</p>
        : <>
          {value.state === 'FAILED' && <p role="alert">Test generation failed. Showing the saved cases.</p>}
          <DataTable rows={rows} getRowKey={t => t.id} columns={testColumns}
            emptyTitle="No tests returned" emptyMessage="Check the test cases in assignment setup." />
        </>}
    </Panel>
  </>
}

function Revision({ api, userId, row, reload, latest }: RevisionProps & { latest: boolean; userId: string; reload: () => void }) {
  const id = row.revision_id
  const [store] = useState(() => revisionProgress(userId, id))
  const [saved] = useState(store.read)
  const [step, setStep] = useState(saved?.step ?? (row.approved ? 3 : 2))
  const [storageFailed, setStorageFailed] = useState(false)
  const tests = useRevisionTests(api, id)
  const [ids, select] = useState<string[]>(row.approved ? [] : saved?.ids ?? [])
  const [editing, edit] = useState<TestDraft>()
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
    if (provider === 'Gemini' && (!statement || !window.confirm(
      'Confirm this synthetic statement contains no personal data, solutions or hidden tests. ' +
      'Send it to Gemini for unverified proposals using free quota?\n\n' + statement
    ))) return
    void run(async () => {
      setGenerating(provider)
      try {
        await api.generateTests(id, { count: quantity }, crypto.randomUUID(), provider === 'Gemini' ? statement : undefined)
        refresh()
      } finally {
        setGenerating(undefined)
      }
    })
  }
  const selected = row.approved ? rows : rows.filter(t => ids.includes(t.id))
  const ready = row.approved || (!locked && canReview(state, rows, ids))
  const editable = !locked && !row.approved && state === 'DONE'
  const verificationAvailable = editable && rows.some(t => canEditTest(t, false))
  function conflict(immutable: boolean) {
    edit(undefined)
    lock(immutable)
    notify(immutable ? '' : 'A test changed in another session. Review the refreshed answers before verifying.')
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
    <SetupSteps step={step} limit={ready ? 3 : 2} busy={busy} go={go} />
    {storageFailed && <p role="status">This tab cannot store your progress. After reloading, recheck the test selection.</p>}
    {review && <h2 className="setup-review">Review</h2>}
    {step !== 2 && <SavedDetails revision={row} step={step} />}
    {step >= 2 && <Panel title={(review ? 'Selected tests · v' : 'Test cases · v') + row.version + (row.approved ? ' · Approved' : ' · Draft')}
      description={row.approved ? 'Approved tests are locked.' : review ? 'Check the selected tests before locking this revision.' : 'Select up to 10 verified tests, including at least one visible to students.'}
      action={<button type="button" disabled={busy} className="text-link" onClick={resetTests}>Refresh tests</button>}>
      {locked && !row.approved && <p role="alert">This revision is read-only. <button type="button"
        className="text-link" onClick={reload}>Reload assignments</button></p>}
      {notice && <p role="status">{notice}</p>}
      {editable && !review && rows.some(t => t.origin === 'GEMINI' && !t.version) &&
        <p className="setup-note">Gemini tests without a version are read-only until the server supports verification.</p>}
      <fieldset className="v2-author" disabled={busy || locked}>
        {support !== 'delivery' && <p className="setup-note">
          {support === 'draft' ? 'This draft does not support Mock tests or class delivery.' : 'This sample supports Mock tests, but cannot be assigned to a class.'}
          {' '}<Link className="text-link" to="/lecturer/assignments/new">Create a new assignment</Link> and choose Use sum sample.
        </p>}
        {!review && !row.approved && remaining > 0 && <ManualTests sample={support !== 'draft'}
          disabled={busy || state !== 'DONE'} save={(data, key, reset) => {
            void run(async () => {
              const result = await api.createManualTest(id, data, key)
              if (result.verified) select(current => [...new Set([...current, result.id])])
              reset()
              refresh()
            })
          }} />}
        {error && <p className="field-error" role="alert">{error} <button type="button" className="text-link" onClick={reload}>Refresh assignments</button></p>}
        {tests.error ? <p role="alert">{tests.error}</p>
          : !state || state === 'PROCESSING' ? <p role="status">{state ? 'Generating tests…' : 'Loading tests…'}</p>
          : <>
            {state === 'FAILED' && <p role="alert">Test generation failed. Check the test set before generating again.</p>}
            {(stale || (review && !ready)) && <p role="alert">The selection is no longer valid. Refresh tests and select verified cases again.</p>}
            {!review && !row.approved && (remaining === 0
              ? <p role="status">Draft full. Delete a test to add more.</p>
              : <>
                <div className="v2-actions">
                  <label className="field">Number of tests<input type="number" min={1} max={remaining} required value={quantity || ''}
                    onChange={e => setCount(Number(e.target.value))} /></label>
                  <button type="button" className="button button-secondary" disabled={support === 'draft' || !Number.isInteger(quantity) || quantity < 1}
                    onClick={() => generate('Mock')}>Generate Mock tests</button>
                  <button type="button" className="button button-secondary" disabled={!statement || !Number.isInteger(quantity) || quantity < 1}
                    onClick={() => generate('Gemini')}>Generate with Gemini</button>
                </div>
                {!statement && <p>Gemini requires the saved statement. Refresh the revision.</p>}
                {generating && <p role="status">Generating tests with {generating}…</p>}
              </>)}
            <DataTable rows={review ? selected : rows} getRowKey={r => r.id} emptyTitle="No tests yet"
              emptyMessage={support === 'draft' ? 'Only draft proposals are available for this statement.' : 'Enter a test manually or generate tests.'}
              columns={[
                ...testColumns,
                { key: 'action', label: 'Selection', render: t => row.approved ? 'Approved' : review ? 'Selected' : <div className="v2-actions">
                  <label><input type="checkbox" disabled={!t.verified || (!ids.includes(t.id) && ids.length >= 10)} checked={ids.includes(t.id)}
                    onChange={e => select(e.target.checked ? [...ids, t.id] : ids.filter(i => i !== t.id))} /> Select</label>
                  {editable && canEditTest(t, row.approved) &&
                    <button type="button" className="text-link" onClick={() => { clear(); notify(''); edit(t) }}>
                      {t.verified ? 'Edit' : 'Edit / Verify'}
                    </button>}
                  <button type="button" className="text-link" onClick={() => {
                    if (window.confirm('Delete this draft test?')) void run(async () => {
                      await api.dropTest(id, t.id)
                      select(current => current.filter(value => value !== t.id))
                      refresh()
                    })
                  }}>Delete</button>
                </div> },
              ]} />
            {!review && !row.approved && state === 'DONE' && (support !== 'draft' || verificationAvailable || verified.length > 0) && !stale && <div className="v2-actions">
              {verified.length > 0 && <button type="button" className="button button-secondary"
                disabled={verified.length > 10 || verified.every(t => ids.includes(t.id))}
                onClick={() => select(verified.map(t => t.id))}>Select all verified tests</button>}
              <p role="status">{selected.length} / 10 selected · {reviewHint(rows, ids, verificationAvailable)}</p>
            </div>}
            {review && !row.approved && <button type="button" className="button button-primary" disabled={!ready || state !== 'DONE'} onClick={() => {
              if (!window.confirm('Approve the selected tests and lock this revision?')) return
              void run(async () => {
                try {
                  await api.approveTests(id, { test_ids: approvalIds(rows, ids) }, crypto.randomUUID())
                } catch (cause) {
                  if (cause instanceof ApiError && cause.code === 'IMMUTABLE') return conflict(true)
                  if (cause instanceof ApiError && cause.code === 'STALE_TEST') return conflict(false)
                  throw cause
                }
                lock(true)
                reload()
              })
            }}>Approve selected ({selected.length})</button>}
          </>}
      </fieldset>
    </Panel>}
    <div className="setup-actions">
      {step > 0 && <button type="button" disabled={busy} className="button button-secondary" onClick={() => go(step - 1)}>Back</button>}
      {!review && <button type="button" className="button button-primary" disabled={busy || (step === 2 && !ready)}
        onClick={() => go(step + 1)}>Next: {['Rubric', 'Test cases', 'Review'][step]}</button>}
    </div>
    {editing && editable && !review && <TestEditor key={editing.id + '-' + editing.version}
      revision={id} test={editing} api={api} conflict={conflict}
      close={() => edit(undefined)} changed={next => {
        tests.setValue(current => current && ({
          ...current, tests: current.tests.map(t => t.id === next.id ? next : t),
        }))
        select(current => current.filter(value => value !== next.id))
        edit(next.verified ? undefined : next)
        notify(next.verified ? 'Answer verified. Select the test to include it in Review.' : 'Changes saved. Review the answer before verifying.')
      }} />}
    {review && row.approved && support === 'delivery' && <DeliveryForm api={api} revision={id} />}
  </>
}
