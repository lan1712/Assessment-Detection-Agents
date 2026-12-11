import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { similarityForViva } from '../../src/integrations/similarity/viva-handoff.mjs'

function fixture(name) {
  return JSON.parse(readFileSync(new URL('../../mock-similarity/fixtures/' + name + '.json', import.meta.url)))
}
const job = fixture('sim_job_done')
const scan = fixture('sim_scan_done')
const id = job.submission_ids[0]
const longExcerpt = Array.from({length: 34}, (_, i) => '// synthetic line ' + (i + 1)).join('\n')

test('projects only the selected member and keeps provider metadata out of the Viva prompt', () => {
  const projected = similarityForViva(job, scan, id, longExcerpt)
  assert.deepEqual(projected, {risk_level: 'high', matched_lines: [{from_line: 12, to_line: 34}]})
})

test('rejects POST_UNKNOWN, stale scan, absent member and lines outside this source', () => {
  for (const args of [
    [fixture('sim_job_post_unknown'), scan, id, longExcerpt],
    [job, {...scan, scan_id: 'other'}, id, longExcerpt],
    [job, scan, 'not-in-job', longExcerpt], [job, scan, id, 'first\nsecond\n'],
    [job, {...scan, status: 'processing'}, id, longExcerpt],
  ]) assert.throws(() => similarityForViva(...args))
})
