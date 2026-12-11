export type StudentAssignment = {
  id: string
  title: string
  course: string
  language: string
  dueLabel: string
  status: 'Open' | 'In progress' | 'Submitted'
}

// Presentation-only demo rows. Student data intentionally has no score or unpublished fields.
export const studentAssignments: StudentAssignment[] = [
  { id: 'assignment-01', title: 'Algorithm warm-up', course: 'Programming fundamentals', language: 'C++', dueLabel: 'Dec 18 · 17:00', status: 'Open' },
  { id: 'assignment-02', title: 'Array practice', course: 'Data structures', language: 'Python', dueLabel: 'Dec 20 · 23:59', status: 'In progress' },
  { id: 'assignment-03', title: 'String utilities', course: 'Programming fundamentals', language: 'Java', dueLabel: 'Dec 12 · 17:00', status: 'Submitted' },
]

export const studentAssignmentDetail = {
  statement: 'Write a program that reads a positive integer and prints a result that follows the assignment instructions.',
  examples: [
    { input: 'Example input', output: 'Example output' },
    { input: 'Another input', output: 'Another output' },
  ],
}
