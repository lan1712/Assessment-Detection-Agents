import test from 'node:test'
import assert from 'node:assert/strict'
import { nextJobQuery, jobFilters, states } from '../src/features/lecturer/jobs/jobPresentation.ts'

test('monitor sends only server filters and treats automatic retry as queued', () => {
  const filters = jobFilters({stage:'JUDGE',language:'cpp',state:'QUEUED'})
  assert.deepEqual(filters, {stage:'JUDGE',language:'cpp',state:'QUEUED'})
  assert.equal(states.AUTO_RETRY,'Auto-retry')
  assert.deepEqual(jobFilters({state:'AUTO_RETRY',stage:'INVALID',language:''}),{})
  assert.deepEqual(jobFilters({state:'toString',stage:'constructor'}),{})
})

test('job cursors are scoped to filters; refresh and filter changes reset navigation', () => {
  const start = {filters:{state:'FAILED'},cursors:[]}
  const second = nextJobQuery(start,{next:'opaque'})
  assert.deepEqual(second.cursors,['opaque'])
  assert.deepEqual(nextJobQuery(second,{previous:true}),start)
  assert.deepEqual(nextJobQuery(second,{filters:{stage:'VIVA'}}),{filters:{stage:'VIVA'},cursors:[]})
  assert.deepEqual(nextJobQuery(second,{filters:second.filters}),start)
  assert.deepEqual(nextJobQuery(second,{next:'opaque'}),second)
})
