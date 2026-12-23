import type { Criterion, TestDraft } from '../shared/api/v2/types.ts'

export type RubricRow = Pick<Criterion, 'key' | 'description'> & { points: string }
export type Case = TestDraft & { selected: boolean }
export type Authoring = { rubric: RubricRow[]; tests: Case[] }

export function initialAuthoring(): Authoring {
  return { rubric: [{ key: 'correctness', description: 'Produces the expected output', points: '10' }], tests: [] }
}

function cents(points: string) {
  if (!/^(?:[0-9](?:\.\d{1,2})?|10(?:\.0{1,2})?)$/.test(points)) return 0
  const [whole, fraction = ''] = points.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

export function totalPoints(rows: RubricRow[]) {
  return rows.reduce((sum, row) => sum + cents(row.points), 0)
}

export function rubricError(rows: RubricRow[]) {
  const keys = rows.map(row => row.key.trim())
  if (rows.some(row => !row.key.trim() || !row.description.trim())) return 'Enter a key and description for each criterion.'
  if (new Set(keys).size !== rows.length) return 'Use a different key for each criterion.'
  if (rows.some(row => !cents(row.points))) return 'Enter 0.01 to 10 points with at most two decimal places.'
  return totalPoints(rows) === 1000 ? '' : 'Rubric points must total 10.00.'
}

export function newTest(): Case {
  return { id: crypto.randomUUID(), input: '', expected_output: '', visibility: 'HIDDEN', verified: false, selected: false }
}

export function generateTests(existing: Case[]): Case[] {
  const inputs = new Set(existing.map(t => t.input))
  let n = 1
  return (['PUBLIC', 'HIDDEN'] as const).map(visibility => {
    while (inputs.has(n + ' ' + (n + 1))) n++
    const a = n++
    return { ...newTest(), visibility, input: a + ' ' + n, expected_output: String(a + n) }
  })
}

export function editTest(test: Case, change: Partial<Pick<Case, 'input' | 'expected_output' | 'visibility'>>): Case {
  return { ...test, ...change, verified: false, selected: false }
}

export function testError(tests: Case[]) {
  if (!tests.some(t => t.selected)) return 'Verify and select at least one test case.'
  if (tests.some(t => t.selected && (!t.verified || !t.expected_output.trim()))) return 'Check the expected output and verify each selected test.'
  return ''
}

export function resetVerification(tests: Case[]) {
  return tests.map(t => t.verified ? editTest(t, {}) : t)
}

export function approve(data: Authoring): Authoring {
  const error = rubricError(data.rubric) || testError(data.tests)
  if (error) throw new Error(error)
  return { rubric: data.rubric.map(r => ({ ...r, key: r.key.trim(), description: r.description.trim() })),
    tests: data.tests.filter(t => t.selected) }
}

export function validAuthoring(data: Authoring, approved = false) {
  return data && Array.isArray(data.rubric) && Array.isArray(data.tests)
    && data.rubric.every(r => r && [r.key, r.description, r.points].every(v => typeof v === 'string'))
    && data.tests.every(t => t && t.id && [t.id, t.input, t.expected_output].every(v => typeof v === 'string')
      && (t.visibility === 'PUBLIC' || t.visibility === 'HIDDEN')
      && typeof t.verified === 'boolean' && typeof t.selected === 'boolean'
      && (!t.selected || t.verified) && (!t.verified || t.expected_output.trim()))
    && new Set(data.tests.map(t => t.id)).size === data.tests.length
    && (!approved || (!rubricError(data.rubric) && data.tests.length > 0 && data.tests.every(t => t.selected)))
}
