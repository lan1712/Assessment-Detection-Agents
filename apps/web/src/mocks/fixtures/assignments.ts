import type { StudentAssignment } from '../../features/student/assignments/assignment.types.ts'
import type { LecturerAssignment } from '../../features/lecturer/lecturer.types.ts'

// Synthetic presentation data only. These rows are not API contract fixtures.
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

export const lecturerAssignments: LecturerAssignment[] = [
  { id: 'assignment-01', title: 'Algorithm warm-up', language: 'C++', dueLabel: 'Dec 18 · 17:00', status: 'Open', submissions: 18 },
  { id: 'assignment-02', title: 'Array practice', language: 'Python', dueLabel: 'Dec 20 · 23:59', status: 'Grading', submissions: 24 },
  { id: 'assignment-03', title: 'String utilities', language: 'Java', dueLabel: 'Dec 12 · 17:00', status: 'Completed', submissions: 21 },
  { id: 'assignment-04', title: 'Loop exercises', language: 'C++', dueLabel: 'Not set', status: 'Draft', submissions: 0 },
]
