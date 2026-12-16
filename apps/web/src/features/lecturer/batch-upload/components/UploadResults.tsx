type Props = { files: string[]; codes: string[]; onReset: () => void }

export function UploadResults({ files, codes, onReset }: Props) {
  return (
    <>
      <p className="inline-note" role="status">Mock data · {files.length} files mapped. No files were uploaded.</p>
      <ul className="check-list">
        {files.map((name, index) => (
          <li key={name}><span>{name}</span><strong>{codes[index].trim()}</strong></li>
        ))}
      </ul>
      <div className="form-actions">
        <button type="button" className="button button-secondary" onClick={onReset}>Start another batch</button>
      </div>
    </>
  )
}
