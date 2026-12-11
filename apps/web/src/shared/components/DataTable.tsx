import type { ReactNode } from 'react'

export type DataColumn<T> = { key: string; label: string; render: (row: T) => ReactNode; className?: string }
type DataTableProps<T> = { columns: DataColumn<T>[]; rows: T[]; getRowKey: (row: T) => string; emptyTitle?: string; emptyMessage?: string }

export function DataTable<T>({ columns, rows, getRowKey, emptyTitle = 'Nothing to show yet', emptyMessage = 'This list will appear here when data is available.' }: DataTableProps<T>) {
  if (rows.length === 0) return <div className="empty-state" role="status"><span aria-hidden="true" className="empty-state-mark">—</span><strong>{emptyTitle}</strong><p>{emptyMessage}</p></div>
  return <div className="table-scroll"><table className="data-table"><thead><tr>{columns.map((column) => <th className={column.className} key={column.key} scope="col">{column.label}</th>)}</tr></thead><tbody>{rows.map((row) => <tr key={getRowKey(row)}>{columns.map((column) => <td className={column.className} key={column.key}>{column.render(row)}</td>)}</tr>)}</tbody></table></div>
}
