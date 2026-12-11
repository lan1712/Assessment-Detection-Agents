import { StatusBadge } from '../../../../shared/components/StatusBadge.tsx'

export function MapStudents({ files }: { files: string[] }) {
  return <div className="mapping-table"><h3>Student mapping · preview</h3>{files.map((file, index) => <div className="mapping-row" key={`${file}-${index}`}><span>{file}</span><input aria-label={`Learner code for ${file}`} placeholder={`Learner ${String(index + 1).padStart(2, '0')}`} /><StatusBadge tone="info">Preview</StatusBadge></div>)}</div>
}
