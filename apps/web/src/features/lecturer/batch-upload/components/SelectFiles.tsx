type SelectFilesProps = { files: string[]; onSelect: (names: string[]) => void }

export function SelectFiles({ files, onSelect }: SelectFilesProps) {
  return <label className={`file-drop${files.length ? ' has-file' : ''}`} htmlFor="batch-files"><span aria-hidden="true" className="upload-icon">↑</span><strong>{files.length ? `${files.length} file(s) selected` : 'Select synthetic source files'}</strong><span>Only filenames are shown; contents are not read.</span><input id="batch-files" multiple onChange={(event) => onSelect(Array.from(event.target.files ?? []).map((file) => file.name))} type="file" /></label>
}
