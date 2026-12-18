import type { GradebookRow } from '../lecturer.types.ts'

export function filterSubmissions(rows: GradebookRow[], search: string, risk: 'ALL' | GradebookRow['risk'],
  publication: 'ALL' | GradebookRow['publication']) {
  const query = search.trim().toLocaleLowerCase()
  return rows.filter(row => (risk === 'ALL' || row.risk === risk)
    && (publication === 'ALL' || row.publication === publication)
    && (!query || `${row.learner} ${row.assignmentTitle}`.toLocaleLowerCase().includes(query)))
}

export function riskCounts(rows: GradebookRow[]) {
  const counts = { High: 0, Medium: 0, Low: 0, other: 0 }
  for (const { risk } of rows) {
    if (risk === 'High' || risk === 'Medium' || risk === 'Low') counts[risk]++
    else counts.other++
  }
  return counts
}
