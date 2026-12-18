import { useState } from 'react'
import { PageHeader } from '../../../shared/components/PageHeader.tsx'
import { useParams } from 'react-router'
import { Panel } from '../../../shared/components/Panel.tsx'
import { MapStudents } from './components/MapStudents.tsx'
import { SelectFiles } from './components/SelectFiles.tsx'
import { UploadResults } from './components/UploadResults.tsx'

const steps = ['Select files', 'Map students', 'Results']

export function BatchUploadPage() {
  const { assignmentId } = useParams()
  return <BatchPreview key={assignmentId} assignmentId={assignmentId} />
}

function BatchPreview({ assignmentId }: { assignmentId?: string }) {
  const [step, setStep] = useState(0)
  const [files, setFiles] = useState<string[]>([])
  const [codes, setCodes] = useState<string[]>([])

  function select(names: string[]) {
    setFiles(names)
    setCodes(names.map(() => ''))
  }

  return (
    <>
      <PageHeader eyebrow={assignmentId ? 'Mock data · Assignment ' + assignmentId : 'Mock data'} title="Batch upload"
        description="Use synthetic files and student codes. Only filenames are read. Nothing is sent to the server." />
      <ol className="stepper batch-steps" aria-label="Batch upload progress">
        {steps.map((label, index) => (
          <li key={label} aria-current={step === index ? 'step' : undefined}
            className={step === index ? 'step-item is-current' : 'step-item'}>
            <span>{index + 1}</span>{label}
          </li>
        ))}
      </ol>
      <Panel title={steps[step]} className="batch-panel">
        {step === 0 && <SelectFiles files={files} onSelect={select} onNext={() => setStep(1)} />}
        {step === 1 && (
          <MapStudents files={files} codes={codes} onChange={setCodes}
            onBack={() => setStep(0)} onNext={() => setStep(2)} />
        )}
        {step === 2 && (
          <UploadResults files={files} codes={codes} onReset={() => {
            select([])
            setStep(0)
          }} />
        )}
      </Panel>
    </>
  )
}
