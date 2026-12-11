import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { studentAssignmentDetail, studentAssignments, type StudentAssignment } from './studentData.ts'
import { DataTable, type DataColumn } from '../../shared/components/DataTable.tsx'
import { FeedbackState } from '../../shared/components/FeedbackState.tsx'
import { MetricCard } from '../../shared/components/MetricCard.tsx'
import { PageHeader } from '../../shared/components/PageHeader.tsx'
import { Panel } from '../../shared/components/Panel.tsx'
import { StatusBadge, type StatusTone } from '../../shared/components/StatusBadge.tsx'

function assignmentTone(status: StudentAssignment['status']): StatusTone {
  if (status === 'Open') return 'positive'
  if (status === 'In progress') return 'info'
  return 'neutral'
}

export function AssignmentListPage() {
  const [search, setSearch] = useState('')
  const rows = useMemo(() => {
    const query = search.trim().toLowerCase()
    return query ? studentAssignments.filter((item) => `${item.title} ${item.course} ${item.language}`.toLowerCase().includes(query)) : studentAssignments
  }, [search])
  const columns: DataColumn<StudentAssignment>[] = [
    { key: 'assignment', label: 'Assignment', render: (item) => <><strong>{item.title}</strong><span className="table-subtext">{item.course}</span></> },
    { key: 'language', label: 'Language', render: (item) => <span className="language-tag">{item.language}</span> },
    { key: 'due', label: 'Due date', render: (item) => item.dueLabel },
    { key: 'status', label: 'Status', render: (item) => <StatusBadge tone={assignmentTone(item.status)}>{item.status}</StatusBadge> },
    { key: 'action', label: '', className: 'table-action', render: (item) => <Link className="text-link" to={`/student/assignments/${item.id}`}>View <span aria-hidden="true">→</span></Link> },
  ]

  return <>
    <PageHeader eyebrow="Student workspace" title="My assignments" description="Keep track of your programming work and submission status." action={<Link className="button button-primary" to="/student/join">Join assignment <span aria-hidden="true">+</span></Link>} />
    <div className="metric-grid metric-grid-three">
      <MetricCard label="Assignments" value={studentAssignments.length} detail="In your workspace" />
      <MetricCard label="In progress" value={studentAssignments.filter((item) => item.status === 'In progress').length} detail="Continue when ready" tone="accent" />
      <MetricCard label="Submitted" value={studentAssignments.filter((item) => item.status === 'Submitted').length} detail="Status only" />
    </div>
    <Panel title="Assignment list" description="Demo data · this Student view contains no scores." className="assignment-panel">
      <div className="table-toolbar"><label className="search-field"><span aria-hidden="true">⌕</span><span className="sr-only">Search assignments</span><input onChange={(event) => setSearch(event.target.value)} placeholder="Search assignments" value={search} /></label><span className="table-count">{rows.length} shown</span></div>
      <DataTable columns={columns} emptyMessage={search ? 'Try another title, course, or language.' : 'New assignments will appear here.'} emptyTitle={search ? 'No matching assignments' : 'No assignments yet'} getRowKey={(item) => item.id} rows={rows} />
    </Panel>
  </>
}

export function AssignmentDetailPage() {
  const { assignmentId } = useParams()
  const assignment = studentAssignments.find((item) => item.id === assignmentId)
  if (!assignment) return <FeedbackState kind="empty" title="Assignment not found" message="Return to your assignment list to choose an available item." />

  return <>
    <PageHeader eyebrow={`${assignment.course} · ${assignment.language}`} title={assignment.title} description="Review the instructions before preparing your solution." action={<StatusBadge tone={assignmentTone(assignment.status)}>{assignment.status}</StatusBadge>} />
    <div className="detail-grid">
      <Panel title="Problem statement" description="Demo instructions">
        <p className="body-copy">{studentAssignmentDetail.statement}</p>
        <div className="example-list">{studentAssignmentDetail.examples.map((example, index) => <div className="example-card" key={example.input}><span className="example-number">Example {index + 1}</span><div><span>Input</span><code>{example.input}</code></div><div><span>Expected output</span><code>{example.output}</code></div></div>)}</div>
      </Panel>
      <aside className="detail-aside">
        <Panel title="Submission" className="submission-panel"><div className="detail-pair"><span>Status</span><strong>{assignment.status === 'Submitted' ? 'Submitted' : 'Not submitted'}</strong></div><div className="detail-pair"><span>Due date</span><strong>{assignment.dueLabel}</strong></div><div className="detail-pair"><span>Allowed file</span><strong>One source file</strong></div><Link className="button button-primary button-full" to={`/student/submit/${assignment.id}`}>Submit solution <span aria-hidden="true">→</span></Link></Panel>
        <Panel title="Before you submit"><ul className="check-list"><li>Check your file before submitting.</li><li>Submission is shown as a local preview.</li><li>This demo does not send files to a server.</li></ul></Panel>
      </aside>
    </div>
  </>
}

export function JoinAssignmentPage() {
  const [code, setCode] = useState('')
  const [showPreview, setShowPreview] = useState(false)
  return <>
    <PageHeader eyebrow="Student workspace" title="Join an assignment" description="Enter the code shared by your lecturer." />
    <Panel title="Assignment code" description="Demo only · joining is not connected to an API." className="join-panel">
      <form className="join-form" onSubmit={(event) => { event.preventDefault(); setShowPreview(true) }}><label htmlFor="assignment-code">Join code</label><input autoComplete="off" id="assignment-code" maxLength={12} onChange={(event) => { setCode(event.target.value.toUpperCase()); setShowPreview(false) }} placeholder="For example, ABC123" value={code} /><p className="field-hint">Ask your lecturer for an assignment code.</p><button className="button button-primary" disabled={code.trim().length < 4} type="submit">Preview join</button>{showPreview && <p className="inline-note" role="status">This is a local preview. No assignment was joined.</p>}</form>
    </Panel>
  </>
}

export function SubmitSolutionPage() {
  const { assignmentId } = useParams()
  const navigate = useNavigate()
  const assignment = studentAssignments.find((item) => item.id === assignmentId)
  const [file, setFile] = useState<File | null>(null)
  const [previewed, setPreviewed] = useState(false)
  if (!assignment) return <FeedbackState kind="empty" title="Assignment not found" message="Return to your assignment list to choose an available item." />

  return <>
    <PageHeader eyebrow={`${assignment.title} · ${assignment.language}`} title="Submit your solution" description="Choose one source file to preview the submission flow." />
    <div className="submit-layout">
      <Panel title="Source file" description="Local demo only · the file is not uploaded or read." className="submit-panel">
        <label className={`file-drop${file ? ' has-file' : ''}`} htmlFor="source-file"><span aria-hidden="true" className="upload-icon">↑</span><strong>{file ? file.name : 'Choose a source file'}</strong><span>{file ? `${(file.size / 1024).toFixed(1)} KB · ready to preview` : 'Select a file from your device'}</span><input accept=".c,.cpp,.h,.hpp,.java,.js,.py,.ts" id="source-file" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setPreviewed(false) }} type="file" /></label>
        {file && <div className="file-row"><span className="file-type">FILE</span><span>{file.name}</span><button aria-label="Remove selected file" className="icon-button" onClick={() => { setFile(null); setPreviewed(false) }} type="button">×</button></div>}
        <div className="form-actions"><button className="button button-secondary" onClick={() => navigate(`/student/assignments/${assignment.id}`)} type="button">Cancel</button><button className="button button-primary" disabled={!file} onClick={() => setPreviewed(true)} type="button">Review submission <span aria-hidden="true">→</span></button></div>
        {previewed && <div className="inline-note" role="status">Preview ready for {file?.name}. Nothing has been uploaded.</div>}
      </Panel>
      <aside className="privacy-note"><span aria-hidden="true">i</span><div><strong>Local preview</strong><p>This page only displays the selected filename and size. It does not read or upload file contents.</p></div></aside>
    </div>
  </>
}
