import test from 'node:test'
import assert from 'node:assert/strict'
import { lecturerRows, filterGrades, riskLabels, reviewLabel } from '../src/mocks/gradebook.ts'
import { accept, parseDemo, optionsFor } from '../src/mocks/languages.ts'
import { ownResults } from '../src/mocks/studentResults.ts'

const item = { id: 'lab', owner: 'teacher', format: 'TEXT', title: 'Lab', statement: 'Sum',
  languages: optionsFor(['cpp', 'python'], { cpp: '', python: '' }) }
const assessment = { revision: 1, scenario: 'NO_PEER', proposed: 7.25, held: false }

test('30 C++ and one Python: NO_PEER stays in manual review, distinct from provider failure', () => {
  const receipts = Array.from({ length: 30 }, (_, i) => ({ assignmentId: item.id, student: 'cpp' + i,
    language: 'cpp', assessment: { ...assessment, scenario: 'low' } }))
  receipts.push({ assignmentId: item.id, student: 'py31', language: 'python', assessment })
  const { rows } = lecturerRows({ items: [item], rooms: [], rows: [] }, receipts, item.owner)
  assert.equal(rows.length, 31)
  const { visible } = filterGrades(rows, new URLSearchParams('language=python&queue=manual'))
  assert.equal(visible.length, 1)
  const [row] = visible
  assert.equal(row.risk, null)
  assert.equal(row.max_similarity, undefined)
  assert.equal(riskLabels[row.reason], 'Không có bài cùng ngôn ngữ để so sánh')
  assert.equal(reviewLabel(row), 'Chờ giảng viên duyệt')
  assert.notEqual(reviewLabel({ ...row, status: 'PUBLISHED' }), reviewLabel(row))
  assert.equal(riskLabels.PROVIDER_ERROR, 'Lỗi dịch vụ so sánh')
  assert.equal(filterGrades(rows, new URLSearchParams('risk=low')).visible.length, 30)
})

test('reload keeps own accepted language and filename; revocation removes stale score and feedback', () => {
  for (const [language, name] of [['cpp', 'lab.cpp'], ['python', 'lab.py']]) {
    const receipt = accept(item, [], 'me', language, { name, size: 15 })
    const demo = parseDemo(JSON.stringify({ items: [item], receipts: [{ ...receipt, student: 'other' }, receipt] }))
    assert.deepEqual(demo.receipts[1], { student: 'me', assignmentId: item.id, language, filename: name })
    const current = () => ownResults(demo.items, demo.receipts, 'me')
    assert.equal(current().length, 1)
    assert.equal(current()[0].language, language)
    demo.receipts[1].assessment = { ...assessment, method: 'KEEP', score: 7.25, feedback: 'Published note' }
    assert.equal(current()[0].result.teacher_feedback, 'Published note')
    demo.receipts[1].assessment.method = 'REVOKE'
    assert.deepEqual(current()[0].result, { status: 'PENDING_REVIEW' })
  }
})
