import { useState } from 'react'
import { FeedbackState } from '../../../shared/components/FeedbackState.tsx'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { Panel } from '../../../shared/components/Panel.tsx'
import { MapStudents } from './components/MapStudents.tsx'
import { SelectFiles } from './components/SelectFiles.tsx'
import { UploadResults } from './components/UploadResults.tsx'

export function BatchUploadPage() {
  const [files, setFiles] = useState<string[]>([])
  return <><PageHeader eyebrow="Lecturer workspace" title="Batch upload" description="Preview multi-file mapping. Files remain in the browser." /><Panel title="Select source files" description="Explicit mock · filenames only; file contents are not read."><SelectFiles files={files} onSelect={setFiles} />{files.length ? <MapStudents files={files} /> : <FeedbackState kind="empty" title="No files selected" message="Choose files to preview the mapping step." />}<UploadResults files={files} /></Panel></>
}
