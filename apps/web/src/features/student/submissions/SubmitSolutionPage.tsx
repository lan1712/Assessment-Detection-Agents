import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { studentAssignments } from '../../../mocks/fixtures/assignments.ts'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'

export function SubmitSolutionPage() {
  const { assignmentId } = useParams()
  const navigate = useNavigate()
  const assignment = studentAssignments.find((item) => item.id === assignmentId)
  const [file, setFile] = useState<File | null>(null)
  const [previewed, setPreviewed] = useState(false)
  if (!assignment) return <FeedbackState kind="empty" title="Assignment not found" message="Return to your assignment list to choose an available item." />
  return <>
    <PageHeader eyebrow={`${assignment.title} · ${assignment.language}`} title="Submit your solution" description="Choose one source file to preview the submission flow." />
    <div className="submit-layout"><Panel title="Source file" description="Local mock only · the file is not uploaded or read." className="submit-panel"><label className={`file-drop${file ? ' has-file' : ''}`} htmlFor="source-file"><span aria-hidden="true" className="upload-icon">↑</span><strong>{file ? file.name : 'Choose a source file'}</strong><span>{file ? `${(file.size / 1024).toFixed(1)} KB · ready to preview` : 'Select a file from your device'}</span><input accept=".c,.cpp,.h,.hpp,.java,.js,.py,.ts" id="source-file" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setPreviewed(false) }} type="file" /></label>{file && <div className="file-row"><span className="file-type">FILE</span><span>{file.name}</span><button aria-label="Remove selected file" className="icon-button" onClick={() => { setFile(null); setPreviewed(false) }} type="button">×</button></div>}<div className="form-actions"><button className="button button-secondary" onClick={() => navigate(`/student/assignments/${assignment.id}`)} type="button">Cancel</button><button className="button button-primary" disabled={!file} onClick={() => setPreviewed(true)} type="button">Review submission <span aria-hidden="true">→</span></button></div>{previewed && <div className="inline-note" role="status">Preview ready for {file?.name}. Nothing has been uploaded.</div>}</Panel><aside className="privacy-note"><span aria-hidden="true">i</span><div><strong>Local preview</strong><p>This page only displays the selected filename and size. It does not read or upload file contents.</p></div></aside></div>
  </>
}
