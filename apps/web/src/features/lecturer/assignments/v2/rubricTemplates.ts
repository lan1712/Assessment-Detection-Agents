import { initialAuthoring, type RubricRow } from '../../../../mocks/authoring.ts'

export const rubricTemplates = [
  {
    id: 'test-only',
    label: 'Test-based grading (10)',
    rows: initialAuthoring().rubric,
  },
  {
    id: 'correctness-and-quality',
    label: 'Correctness and code quality (5 / 5)',
    rows: [
      { key: 'correctness', description: 'Produces the expected output', points: '5' },
      { key: 'style', description: 'Use meaningful names, readable formatting, clear structure and control flow, and avoid unnecessary code.', points: '5' },
    ],
  },
  {
    id: 'algorithm-and-efficiency',
    label: 'Algorithm and efficiency (5 / 2 / 1 / 2)',
    rows: [
      { key: 'correctness', description: 'Produces the expected output', points: '5' },
      { key: 'time_complexity', description: 'Use an algorithm with time complexity appropriate for the input limits.', points: '2' },
      { key: 'space_complexity', description: 'Use auxiliary memory appropriate for the input limits.', points: '1' },
      { key: 'style', description: 'Use meaningful names, readable formatting and clear program structure.', points: '2' },
    ],
  },
] as const satisfies readonly { id: string; label: string; rows: readonly RubricRow[] }[]

export function matchingRubricTemplate(rows: readonly RubricRow[]) {
  return rubricTemplates.find(template => template.rows.length === rows.length &&
    template.rows.every((row, i) => row.key === rows[i].key &&
      row.description === rows[i].description && row.points === rows[i].points))
}
