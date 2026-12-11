export type StudentAssignment = {
  id: string
  title: string
  course: string
  language: string
  dueLabel: string
  status: 'Open' | 'In progress' | 'Submitted'
}
