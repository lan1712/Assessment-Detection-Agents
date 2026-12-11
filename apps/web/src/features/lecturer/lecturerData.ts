export type LecturerAssignment = { id: string; title: string; language: string; dueLabel: string; status: 'Open' | 'Grading' | 'Draft' | 'Completed'; submissions: number }
export type GradebookRow = { id: string; learner: string; verdict: 'Accepted' | 'Wrong answer' | 'Pending'; tests: string; risk: 'Low' | 'Medium' | 'High' | '—'; aiScore: string; finalScore: string; publication: 'Published' | 'Pending review' | 'Unpublished' }
export type JobRow = { id: string; stage: 'JUDGE' | 'STATIC' | 'SIMILARITY' | 'ASSESS'; state: 'SUCCEEDED' | 'QUEUED' | 'RETRY_WAIT' | 'FAILED'; updated: string }

export const lecturerAssignments: LecturerAssignment[] = [
  { id: 'assignment-01', title: 'Algorithm warm-up', language: 'C++', dueLabel: 'Dec 18 · 17:00', status: 'Open', submissions: 18 },
  { id: 'assignment-02', title: 'Array practice', language: 'Python', dueLabel: 'Dec 20 · 23:59', status: 'Grading', submissions: 24 },
  { id: 'assignment-03', title: 'String utilities', language: 'Java', dueLabel: 'Dec 12 · 17:00', status: 'Completed', submissions: 21 },
  { id: 'assignment-04', title: 'Loop exercises', language: 'C++', dueLabel: 'Not set', status: 'Draft', submissions: 0 },
]

// Lecturer-only sample rows, separate from Student assignment data.
export const gradebookRows: GradebookRow[] = [
  { id: 'learner-01', learner: 'Learner 01', verdict: 'Accepted', tests: '5/5', risk: 'Low', aiScore: '9.2', finalScore: '9.2', publication: 'Published' },
  { id: 'learner-02', learner: 'Learner 02', verdict: 'Accepted', tests: '5/5', risk: 'High', aiScore: '9.5', finalScore: '—', publication: 'Pending review' },
  { id: 'learner-03', learner: 'Learner 03', verdict: 'Wrong answer', tests: '3/5', risk: 'Medium', aiScore: '6.8', finalScore: '6.8', publication: 'Published' },
  { id: 'learner-04', learner: 'Learner 04', verdict: 'Pending', tests: '—', risk: '—', aiScore: '—', finalScore: '—', publication: 'Unpublished' },
]

export const jobRows: JobRow[] = [
  { id: 'JOB-001', stage: 'JUDGE', state: 'SUCCEEDED', updated: 'A moment ago' },
  { id: 'JOB-002', stage: 'STATIC', state: 'SUCCEEDED', updated: '2 min ago' },
  { id: 'JOB-003', stage: 'SIMILARITY', state: 'RETRY_WAIT', updated: '3 min ago' },
  { id: 'JOB-004', stage: 'JUDGE', state: 'FAILED', updated: '5 min ago' },
]
