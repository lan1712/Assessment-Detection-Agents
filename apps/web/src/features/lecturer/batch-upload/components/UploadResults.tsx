import { useState } from 'react'

export function UploadResults({ files }: { files: string[] }) {
  const [previewed, setPreviewed] = useState(false)
  return <><div className="form-actions"><button className="button button-primary" disabled={!files.length} onClick={() => setPreviewed(true)} type="button">Preview batch</button></div>{previewed && <p className="inline-note" role="status">Batch preview ready for {files.length} file(s). No files were uploaded.</p>}</>
}
