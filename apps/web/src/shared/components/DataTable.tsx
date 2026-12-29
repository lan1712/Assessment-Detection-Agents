import { useLanguage } from '../../i18n/LanguageProvider.tsx'
import type { ReactNode } from 'react'

export type DataColumn<T> = { key: string; label: string; render: (row: T) => ReactNode; className?: string }
type DataTableProps<T> = { columns: DataColumn<T>[]; rows: T[]; getRowKey: (row: T) => string; emptyTitle?: string; emptyMessage?: string }

export function DataTable<T>({ columns, rows, getRowKey, emptyTitle = 'Nothing to show yet', emptyMessage = 'This list will appear here when data is available.' }: DataTableProps<T>) {
  const { ui } = useLanguage()
  if (rows.length === 0) return <div className="empty-state" role="status"><span aria-hidden="true" className="empty-state-mark">—</span><strong>{ui(emptyTitle)}</strong><p>{ui(emptyMessage)}</p></div>
  return <div className="table-scroll">
    <table className="data-table" role="table">
      <thead role="rowgroup"><tr role="row">{columns.map(column =>
        <th role="columnheader" className={column.className} key={column.key} scope="col">
          {column.label || <span className="sr-only">{ui('Action')}</span>}
        </th>)}</tr></thead>
      <tbody role="rowgroup">{rows.map(row =>
        <tr key={getRowKey(row)} role="row">{columns.map(column =>
          <td role="cell" className={column.className} key={column.key}>
            <span aria-hidden="true" className="cell-label">{column.label || ui('Action')}</span>
            <div className="cell-value">{column.render(row)}</div>
          </td>)}</tr>)}</tbody>
    </table>
  </div>
}
