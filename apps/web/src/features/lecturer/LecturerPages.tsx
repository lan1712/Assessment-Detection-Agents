import { useState } from 'react'
import { questionsFor } from './vivaFixture.ts'
import { Link, useParams } from 'react-router'
import { gradebookRows, jobRows, lecturerAssignments, type GradebookRow, type JobRow, type LecturerAssignment } from './lecturerData.ts'
import { DataTable, type DataColumn } from '../../shared/components/DataTable.tsx'
import { FeedbackState } from '../../shared/components/FeedbackState.tsx'
import { MetricCard } from '../../shared/components/MetricCard.tsx'
import { PageHeader } from '../../shared/components/PageHeader.tsx'
import { Panel } from '../../shared/components/Panel.tsx'
import { StatusBadge, type StatusTone } from '../../shared/components/StatusBadge.tsx'

function assignmentTone(status: LecturerAssignment['status']): StatusTone {
  if (status === 'Open') return 'positive'
  if (status === 'Grading') return 'info'
  if (status === 'Draft') return 'neutral'
  return 'pending'
}

function jobTone(state: JobRow['state']): StatusTone {
  if (state === 'SUCCEEDED') return 'positive'
  if (state === 'FAILED') return 'danger'
  if (state === 'RETRY_WAIT') return 'pending'
  return 'info'
}

function publicationTone(status: GradebookRow['publication']): StatusTone {
  if (status === 'Published') return 'positive'
  if (status === 'Pending review') return 'pending'
  return 'neutral'
}

export function LecturerDashboardPage() {
  const columns: DataColumn<LecturerAssignment>[] = [
    { key: 'assignment', label: 'Assignment', render: (item) => <><strong>{item.title}</strong><span className="table-subtext">{item.language}</span></> },
    { key: 'due', label: 'Due date', render: (item) => item.dueLabel },
    { key: 'submissions', label: 'Submissions', render: (item) => item.submissions },
    { key: 'status', label: 'Status', render: (item) => <StatusBadge tone={assignmentTone(item.status)}>{item.status}</StatusBadge> },
    { key: 'action', label: '', className: 'table-action', render: () => <Link className="text-link" to="/lecturer/gradebook">Manage <span aria-hidden="true">→</span></Link> },
  ]

  return <>
    <PageHeader eyebrow="Lecturer workspace" title="Your workspace" description="Manage assignments and review assessment progress." action={<Link className="button button-primary" to="/lecturer/assignments/new">Create assignment <span aria-hidden="true">+</span></Link>} />
    <div className="metric-grid metric-grid-four"><MetricCard label="Assignments" value={lecturerAssignments.length} detail="Across your workspace" /><MetricCard label="Submissions" value={63} detail="Demo total" /><MetricCard label="Pending review" value={1} detail="Needs lecturer review" tone="warning" /><MetricCard label="Published" value={2} detail="Results released" tone="accent" /></div>
    <Panel title="My assignments" description="Demo data · lecturer preview." action={<Link className="text-link" to="/lecturer/gradebook">Open gradebook →</Link>}><DataTable columns={columns} getRowKey={(item) => item.id} rows={lecturerAssignments} /></Panel>
  </>
}

export function CreateAssignmentPage() {
  const [step, setStep] = useState(0)
  const steps = ['Basic info', 'Test cases', 'Rubric', 'Review']
  return <>
    <PageHeader eyebrow="Lecturer workspace" title="Create assignment" description="Four-step form preview · changes are not saved." />
    <div aria-label="Assignment setup steps" className="stepper">{steps.map((label, index) => <button aria-current={index === step ? 'step' : undefined} className={`step-item${index === step ? ' is-current' : ''}${index < step ? ' is-complete' : ''}`} key={label} onClick={() => setStep(index)} type="button"><span>{index + 1}</span>{label}</button>)}</div>
    <Panel title={steps[step]} description={`Step ${step + 1} of ${steps.length} · demo form`} className="wizard-panel">
      {step === 0 && <div className="form-grid"><label className="field field-wide">Assignment title<input defaultValue="Algorithm warm-up" /></label><label className="field">Programming language<select defaultValue="C++"><option>C++</option><option>Python</option><option>Java</option></select></label><label className="field">Deadline<input defaultValue="2026-12-18T17:00" type="datetime-local" /></label><label className="field field-wide">Problem statement<textarea defaultValue="Write a program that follows the assignment instructions." rows={4} /></label></div>}
      {step === 1 && <div className="wizard-placeholder"><div className="placeholder-icon">01</div><h3>Test cases</h3><p>Public and hidden test cases would be configured in this step.</p><button className="button button-secondary" type="button">+ Add test case</button></div>}
      {step === 2 && <div className="rubric-list"><div><strong>Correctness</strong><span>Deterministic evaluation</span><input aria-label="Correctness points" defaultValue="5" type="number" /></div><div><strong>Efficiency</strong><span>Assessment criterion</span><input aria-label="Efficiency points" defaultValue="3" type="number" /></div><div><strong>Code style</strong><span>Assessment criterion</span><input aria-label="Code style points" defaultValue="2" type="number" /></div><p className="field-hint">Rubric values are illustrative and have not been connected to scoring.</p></div>}
      {step === 3 && <div className="review-summary"><div><span>Title</span><strong>Algorithm warm-up</strong></div><div><span>Language</span><strong>C++</strong></div><div><span>Test cases</span><strong>Demo setup</strong></div><div><span>Rubric</span><strong>Illustrative · 10 points</strong></div><div className="review-warning">Review assignment content and settings before publishing. This preview does not create an assignment.</div></div>}
      <div className="form-actions wizard-actions"><button className="button button-secondary" disabled={step === 0} onClick={() => setStep((current) => current - 1)} type="button">Back</button><div className="spacer" /><button className="button button-secondary" onClick={() => setStep(0)} type="button">Reset preview</button><button className="button button-primary" onClick={() => setStep((current) => Math.min(current + 1, steps.length - 1))} type="button">{step === steps.length - 1 ? 'Preview complete' : 'Save & continue'} <span aria-hidden="true">→</span></button></div>
      <p className="local-only-note">Local-only interaction · no assignment data is sent or saved.</p>
    </Panel>
  </>
}

export function GradebookPage() {
  const columns: DataColumn<GradebookRow>[] = [
    { key: 'learner', label: 'Learner', render: (row) => <strong>{row.learner}</strong> },
    { key: 'verdict', label: 'Verdict', render: (row) => <span className={`verdict verdict-${row.verdict.toLowerCase().replace(' ', '-')}`}>{row.verdict}</span> },
    { key: 'tests', label: 'Tests', render: (row) => row.tests },
    { key: 'risk', label: 'Similarity review', render: (row) => row.risk === '—' ? '—' : <StatusBadge tone={row.risk === 'High' ? 'danger' : row.risk === 'Medium' ? 'pending' : 'neutral'}>{row.risk}</StatusBadge> },
    { key: 'ai-score', label: 'Assessment score', render: (row) => row.aiScore },
    { key: 'final', label: 'Final score', render: (row) => <strong>{row.finalScore}</strong> },
    { key: 'publication', label: 'Publication', render: (row) => <StatusBadge tone={publicationTone(row.publication)}>{row.publication}</StatusBadge> },
    { key: 'action', label: '', className: 'table-action', render: (row) => <Link className="text-link" to={`/lecturer/submissions/${row.id}`}>View</Link> },
  ]
  return <>
    <PageHeader eyebrow="Assessment · demo data" title="Gradebook" description="Review submission status and publication state for this assignment." action={<StatusBadge tone="info">Algorithm warm-up</StatusBadge>} />
    <div className="metric-grid metric-grid-four"><MetricCard label="Accepted submissions" value={3} /><MetricCard label="Published" value={2} tone="accent" /><MetricCard label="Pending review" value={1} tone="warning" /><MetricCard label="Unpublished" value={1} /></div>
    <Panel title="Assessment results" description="Lecturer-only demo rows. Similarity is a review signal, not a misconduct finding."><div className="table-toolbar"><label className="search-field"><span aria-hidden="true">⌕</span><span className="sr-only">Search gradebook</span><input placeholder="Search learner" /></label><button className="button button-secondary button-small" type="button">Filter risk</button></div><DataTable columns={columns} getRowKey={(row) => row.id} rows={gradebookRows} /><p className="table-footer-note">Pending and unpublished scores appear only in this Lecturer view.</p></Panel>
  </>
}

export function SubmissionReviewPage() {
  const { submissionId } = useParams()
  const id = submissionId === 'demo-01' ? 'learner-02' : submissionId
  const row = gradebookRows.find(item => item.id === id)
  if (!row) return <FeedbackState kind="error" title="Submission unavailable" message="No matching review fixture." />
  if (row.id !== 'learner-02') return <Panel title={row.learner} description={row.publication}>
    <p>Similarity risk · {row.risk}</p>
    <FeedbackState kind="empty" title="No review excerpt" message="This fixture has gradebook data only." />
  </Panel>
  const questions = questionsFor(row.id)
  return <>
    <PageHeader eyebrow="Lecturer workspace · demo submission" title="Submission review" description={`Submission ${submissionId ?? 'demo-01'} · local mock data.`} />
    <div className="risk-banner"><strong>Similarity risk · {row.risk}</strong><span>Local mock result</span></div>
    {questions.length > 0 && <Panel title="Viva questions" description="Lecturer review · synthetic questions for the source preview below.">
      <ol>{questions.map(item => <li key={item.line}><strong>Line {item.line}</strong> · {item.question}
        <details><summary>Expected answer</summary>{item.answer}</details></li>)}</ol>
    </Panel>}
    <div className="review-grid"><Panel title="Source preview" description="Read-only mock excerpt · no submitted code is executed." className="code-panel"><div className="code-toolbar"><span>solution.cpp</span><span>Mock source</span></div><pre><code>{`01  // Sample code preview\n02  int calculate(int value) {\n03    if (value <= 1) return value;\n04    return calculate(value - 1);\n05  }`}</code></pre></Panel><Panel title="Review signals" className="review-signals"><div className="similarity-value"><span>Similarity signal</span><strong>Demo only</strong></div><p className="body-copy">A similarity signal needs human review in context. It is not a conclusion on its own.</p><div className="detail-pair"><span>Assessment score</span><strong>Demo value</strong></div><div className="detail-pair"><span>Final score</span><StatusBadge tone="pending">Pending</StatusBadge></div><button className="button button-primary button-full" type="button">Continue review</button><p className="field-hint">Review actions are not connected in this prototype.</p></Panel></div>
  </>
}

export function BatchUploadPage() {
  const [files, setFiles] = useState<string[]>([])
  return <>
    <PageHeader eyebrow="Lecturer workspace" title="Batch upload" description="Preview a multi-file submission workflow. No files leave this browser." />
    <Panel title="Select source files" description="Demo only · local filenames are displayed; contents are not read."><label className="file-drop" htmlFor="batch-files"><span aria-hidden="true" className="upload-icon">↑</span><strong>Select student source files</strong><span>Choose files from your device for a local preview.</span><input id="batch-files" multiple onChange={(event) => setFiles(Array.from(event.target.files ?? []).map((file) => file.name))} type="file" /></label>{files.length > 0 ? <div className="mapping-table"><h3>Student mapping</h3>{files.map((file, index) => <div className="mapping-row" key={`${file}-${index}`}><span>{file}</span><input aria-label={`Learner code for ${file}`} placeholder={`Learner ${String(index + 1).padStart(2, '0')}`} /><StatusBadge tone="info">Preview</StatusBadge></div>)}</div> : <FeedbackState kind="empty" title="No files selected" message="Choose files to preview the mapping step." />}<div className="form-actions"><button className="button button-primary" disabled={files.length === 0} type="button">Review preview</button></div></Panel>
  </>
}

export function JobMonitoringPage() {
  const columns: DataColumn<JobRow>[] = [
    { key: 'job', label: 'Job', render: (row) => <strong>{row.id}</strong> },
    { key: 'stage', label: 'Stage', render: (row) => <span className="language-tag">{row.stage}</span> },
    { key: 'state', label: 'State', render: (row) => <StatusBadge tone={jobTone(row.state)}>{row.state}</StatusBadge> },
    { key: 'updated', label: 'Updated', render: (row) => row.updated },
    { key: 'action', label: '', className: 'table-action', render: (row) => <button className="text-link" type="button">{row.state === 'FAILED' ? 'View details' : 'View'}</button> },
  ]
  return <><PageHeader eyebrow="Assessment · demo data" title="Job monitoring" description="High-level processing status for lecturer review." /><div className="risk-banner risk-banner-neutral"><strong>Background processing</strong><span>Internal execution metadata is intentionally omitted from this UI.</span></div><Panel title="Recent jobs" description="Demo rows · status labels only."><DataTable columns={columns} getRowKey={(row) => row.id} rows={jobRows} /><p className="table-footer-note">Recovery actions require an authorized backend flow and are not available in this prototype.</p></Panel></>
}
