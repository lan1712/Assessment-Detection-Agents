import type { GradebookRow } from '../../features/lecturer/lecturer.types.ts'

// Synthetic lecturer-only preview rows; not canonical assessment DTOs.
export const gradebookRows: GradebookRow[] = [
  { id: 'learner-01', learner: 'Learner 01', verdict: 'Accepted', tests: '5/5', risk: 'Low', aiScore: '9.2', finalScore: '9.2', publication: 'Published' },
  { id: 'learner-02', learner: 'Learner 02', verdict: 'Accepted', tests: '5/5', risk: 'High', aiScore: '9.5', finalScore: '—', publication: 'Pending review' },
  { id: 'learner-03', learner: 'Learner 03', verdict: 'Wrong answer', tests: '3/5', risk: 'Medium', aiScore: '6.8', finalScore: '6.8', publication: 'Published' },
  { id: 'learner-04', learner: 'Learner 04', verdict: 'Pending', tests: '—', risk: '—', aiScore: '—', finalScore: '—', publication: 'Unpublished' },
]
