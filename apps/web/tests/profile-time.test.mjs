import test from 'node:test'
import assert from 'node:assert/strict'
import { formatDateTime } from '../src/shared/display.ts'
import { localDeadline } from '../src/features/lecturer/gradebook/grading.ts'

test('a single instant follows the selected profile time zone and crosses dates safely', () => {
  const instant = '2027-01-05T16:15:30.000Z'
  assert.equal(formatDateTime(instant, true, 'Asia/Tokyo'), '06/01/2027 01:15:30')
  assert.equal(localDeadline(instant, 'America/New_York'), '2027-01-05T11:15:30')
  assert.equal(localDeadline('2027-07-05T16:15:30Z', 'America/New_York'), '2027-07-05T12:15:30')
})
