import type { GradebookRow } from '../../features/lecturer/lecturer.types.ts'

// Synthetic Lecturer-only rows; these are UI fixtures, not backend response DTOs.
export const gradebookRows: GradebookRow[] = [
  { id: 'submission-synthetic-01', assignmentTitle: 'Synthetic · Array basics', learner: 'Synthetic Student 01', verdict: 'Accepted', tests: '5/5', risk: 'Low', aiScore: '9.20', finalScore: '9.20', publication: 'Published' },
  { id: 'submission-synthetic-02', assignmentTitle: 'Synthetic · Array basics', learner: 'Synthetic Student 02', verdict: 'Accepted', tests: '5/5', risk: 'High', aiScore: '9.50', finalScore: null, publication: 'Pending review' },
  { id: 'submission-synthetic-03', assignmentTitle: 'Synthetic · Loop practice', learner: 'Synthetic Student 03', verdict: 'Wrong answer', tests: '3/5', risk: 'Medium', aiScore: '6.80', finalScore: '6.80', publication: 'Published' },
  { id: 'submission-synthetic-04', assignmentTitle: 'Synthetic · Loop practice', learner: 'Synthetic Student 04', verdict: 'Pending', tests: '0/0', risk: 'No result', aiScore: null, finalScore: null, publication: 'Unpublished' },
]
