import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import type { V2Client } from '../../../../app/workspace.ts'
import type { RevisionSummary } from '../../../../shared/api/v2/types.ts'
import { PageHeader } from '../../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../../shared/components/Panel.tsx'
import { DataTable } from '../../../../shared/components/DataTable.tsx'
import { normalize } from '../../../../shared/normalize.ts'
import { Draft } from './Draft.tsx'
import { DeliveryForm } from './DeliveryForm.tsx'
import { approvalIds } from './model.ts'
import { useAction, useList } from './requests.ts'
import './author.css'

type Props = { api: V2Client }

export default function Assignments({ api, create, userId }: Props & { create: boolean; userId: string }) {
  return create ? <Draft api={api} userId={userId} /> : <Library api={api} />
}

function Library({ api }: Props) {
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
    {error || (id && value && !match) ? <p role="alert" className="field-error">{error || 'Revision not found.'}
      {' '}<button type="button" className="text-link" onClick={reload}>Refresh assignments</button></p>
      : !rows ? <p role="status">Loading assignments…</p>
      : match ? <Revision key={match.revision_id} api={api} row={match} reload={reload} />
      : <Panel title="Assignment library" action={<button className="text-link" onClick={reload}>Refresh assignments</button>}>
          <label className="field">Search assignments<input type="search" value={search} onChange={e => setSearch(e.target.value)} /></label>
          <DataTable rows={rows} getRowKey={r => r.revision_id}
            emptyTitle={search ? 'No matches' : 'No assignments yet'} emptyMessage={search ? 'Try another title.' : 'Create a draft to get started.'}
            columns={[
              { key: 'title', label: 'Title', render: r => <Link className="text-link" to={'?revision=' + r.revision_id}>{r.title}</Link> },
              { key: 'version', label: 'Revision', render: r => 'v' + r.version + ' · ' + r.revision_id.slice(-6) },
              { key: 'state', label: 'Tests', render: r => r.approved ? 'Approved' : 'Draft' },
            ]} />
        </Panel>}
  </>
}

function Revision({ api, row, reload }: Props & { row: RevisionSummary; reload: () => void }) {
  const id = row.revision_id
  const read = useCallback((signal: AbortSignal) => api.listTests(id, signal), [api, id])
  const tests = useList(read)
  const [ids, select] = useState<string[]>([])
  const [count, setCount] = useState(4)
  const { busy, error, run } = useAction()
  const state = tests.value?.state
  const refresh = tests.reload
  useEffect(() => {
    if (state !== 'PROCESSING') return
    const timer = window.setTimeout(refresh, 2500)
    return () => clearTimeout(timer)
  }, [state, refresh])
  const rows = tests.value?.tests ?? []
  const selected = rows.filter(t => ids.includes(t.id))
  const ready = selected.some(t => t.visibility === 'PUBLIC') && selected.length <= 10
  function resetTests() { select([]); refresh() }
  return <>
    <Panel title={'Test cases · v' + row.version + (row.approved ? ' · Approved' : ' · Draft')}
      description={row.approved ? 'Approved tests are locked.' : 'Generate simulated tests, then select up to 10 verified cases including one public case.'}
      action={<button type="button" disabled={busy} className="text-link" onClick={resetTests}>Refresh tests</button>}>
      <fieldset className="v2-author" disabled={busy}>
        {tests.error ? <p role="alert">{tests.error}</p>
          : !state || state === 'PROCESSING' ? <p role="status">{state ? 'Generating tests…' : 'Loading tests…'}</p>
          : <>
            {state === 'FAILED' && <p role="alert">Test generation failed. Check the test set before generating again.</p>}
            {!row.approved && <form className="v2-actions" onSubmit={e => {
              e.preventDefault()
              void run(async () => { await api.generateTests(id, { count }, crypto.randomUUID()); resetTests() })
            }}>
              <label className="field">Number of tests<input type="number" min={1} max={10} required value={count || ''}
                onChange={e => setCount(Number(e.target.value))} /></label>
              <button className="button button-secondary">Generate Mock tests</button>
            </form>}
            <DataTable rows={rows} getRowKey={r => r.id} emptyTitle="No tests yet" emptyMessage="Generate tests to review the expected output."
              columns={[
                { key: 'type', label: 'Visibility', render: t => t.visibility },
                { key: 'input', label: 'Input', render: t => <pre>{t.input}</pre> },
                { key: 'output', label: 'Expected output', render: t => <pre>{t.expected_output}</pre> },
                { key: 'verified', label: 'Verification', render: t => t.verified ? 'Verified' : 'Not verified' },
                { key: 'action', label: 'Selection', render: t => row.approved ? 'Approved' : <div className="v2-actions">
                  <label><input type="checkbox" disabled={!t.verified} checked={ids.includes(t.id)}
                    onChange={e => select(e.target.checked ? [...ids, t.id] : ids.filter(i => i !== t.id))} /> Select</label>
                  <button type="button" className="text-link" onClick={() => {
                    if (window.confirm('Delete this draft test?')) void run(async () => { await api.dropTest(id, t.id); resetTests() })
                  }}>Delete</button>
                </div> },
              ]} />
            {!row.approved && <button type="button" className="button button-primary" disabled={!ready || state !== 'DONE'} onClick={() => {
              if (!window.confirm('Approve the selected tests and lock this revision?')) return
              void run(async () => {
                await api.approveTests(id, { test_ids: approvalIds(rows, ids) }, crypto.randomUUID())
                reload()
              })
            }}>Approve selected ({selected.length})</button>}
          </>}
        {error && <p className="field-error" role="alert">{error} <button type="button" className="text-link" onClick={reload}>Refresh assignments</button></p>}
      </fieldset>
    </Panel>
    {row.approved && <DeliveryForm api={api} revision={id} />}
  </>
}
