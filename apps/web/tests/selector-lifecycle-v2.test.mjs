import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act, createElement as h } from 'react'
import { MemoryRouter } from 'react-router'
import { createServer } from 'vite'

const dom = new JSDOM('<main></main>', { url: 'http://localhost/', pretendToBeVisual: true })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator })
globalThis.window = dom.window
globalThis.document = dom.window.document
globalThis.Element = window.Element
globalThis.HTMLAnchorElement = window.HTMLAnchorElement
globalThis.IS_REACT_ACT_ENVIRONMENT = true
window.HTMLDialogElement.prototype.showModal = function () { this.open = true }
window.HTMLDialogElement.prototype.close = function () { this.open = false }
const { createRoot } = await import('react-dom/client')
const vite = await createServer({
  configFile: false, envDir: false,
  define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') },
  server: { middlewareMode: true, hmr: false, watch: null },
})
after(async () => {
  await vite.close()
  dom.window.close()
})

const { default: Workspace } = await vite.ssrLoadModule('/src/features/lecturer/gradebook/V2Gradebook.tsx')
const { createV2Client } = await vite.ssrLoadModule('/src/shared/api/v2/client.ts')
const room = { id: crypto.randomUUID(), name: 'First class' }
const revision = { assessment_id: crypto.randomUUID(), revision_id: crypto.randomUUID() }
const delivery = { id: crypto.randomUUID(), class_id: room.id, revision_id: revision.revision_id,
  revision: 1, mode: 'MANUAL', status: 'OPEN', opens_at: '2026-01-01T00:00:00Z', deadline_at: '2027-01-01T00:00:00Z' }

function setup(t) {
  const errors = []
  const capture = event => errors.push(event.message)
  window.addEventListener('error', capture)
  t.after(() => {
    window.removeEventListener('error', capture)
    assert.deepEqual(errors, [], 'No unhandled errors in UI events')
  })
  let name = room.name
  let approved = false
  const calls = []
  const reads = {
    '/classes': () => [{ ...room, name }],
    '/revisions': () => [{ ...revision, title: 'Synthetic', version: 1, approved }],
    ['/classes/' + room.id + '/deliveries']: () => [delivery],
    ['/deliveries/' + delivery.id + '/gradebook']: () => [],
    ['/deliveries/' + delivery.id + '/jobs?limit=8']: () => ({ items: [] }),
  }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = url.slice('/api/v2'.length)
    if (init.method === 'POST' && path === '/deliveries') {
      reads['/classes/' + room.id + '/deliveries'] = () => [delivery]
      return Response.json(delivery)
    }
    if (init.method === 'POST' && path.endsWith('/members')) {
      reads[path] = () => [{ student_id: crypto.randomUUID(), display_name: 'Member A', student_code: '001' }]
      return Response.json({ affected: 1 })
    }
    if (init.method === 'PATCH') {
      name = JSON.parse(init.body).name
      return Response.json({ ...room, name })
    }
    if (init.method === 'POST' && path.endsWith('/approve')) {
      approved = true
      return Response.json({ revision_id: revision.revision_id })
    }
    if (init.method === 'POST' && path.endsWith('/review')) return Response.json({ status: 'REVOKED' })
    calls.push(path)
    return Response.json(await reads[path]())
  })
  const api = createV2Client('synthetic')
  const root = createRoot(document.querySelector('main'))
  t.after(() => act(async () => root.unmount()))
  const render = (Component, props) => act(async () => {
    root.render(h(MemoryRouter, null, h(Component, { api, ...props })))
  })
  const visit = (view) => act(async () => {
    root.render(h(MemoryRouter, null, h(Workspace, {
      api, deliveries: view === 'schedule', jobs: view === 'jobs', evidence: view === 'viva',
    })))
  })
  return { api, reads, visit, calls, render }
}

test('a mounted selector reflects a rename and approval that finish after navigation', async t => {
  const { api, visit, calls } = setup(t)
  await visit('schedule')
  assert.match(document.body.textContent, /First class/)
  await act(async () => { await api.editClass(room.id, { name: 'Renamed class' }) })
  assert.match(document.body.textContent, /Renamed class/)
  calls.length = 0
  await act(async () => { await api.approveTests(revision.revision_id, { test_ids: [] }, crypto.randomUUID()) })
  assert.deepEqual(calls, ['/revisions'])
  assert.match(document.body.textContent, /Select an assignment/)
})

test('reuse the active selectors, refresh scores, expire at the deadline and after 30 seconds', async t => {
  const { visit, calls } = setup(t)
  let now = Date.parse(delivery.deadline_at) - 1000
  t.mock.method(Date, 'now', () => now)
  await visit('schedule')
  assert.equal(calls.length, 3)
  calls.length = 0
  await visit('grades')
  await visit('viva')
  const grades = '/deliveries/' + delivery.id + '/gradebook'
  assert.deepEqual(calls.splice(0), [grades, grades])
  now += 1000
  await visit('jobs')
  assert.deepEqual(calls.splice(0), ['/classes/' + room.id + '/deliveries', '/deliveries/' + delivery.id + '/jobs?limit=8'])
  now += 31000
  await visit('schedule')
  assert.equal(calls.length, 3)
})

test('changing panels during a pending class read keeps one transport', async t => {
  const { visit, calls, reads } = setup(t)
  const wait = Promise.withResolvers()
  reads['/classes'] = () => wait.promise
  await visit('schedule')
  await visit('viva')
  await act(async () => { wait.resolve([room]) })
  assert.equal(calls.filter(path => path === '/classes').length, 1)
  assert.match(document.body.textContent, /Submissions/)
})

test('closing the page cancels a suspended status check', async () => {
  const { waitForActivePage } = await vite.ssrLoadModule('/src/shared/usePageActivity.ts')
  const controller = new AbortController()
  Object.defineProperty(document, 'hidden', { configurable: true, value: true })
  try {
    const check = waitForActivePage(controller.signal)
    controller.abort()
    await assert.rejects(check, { name: 'AbortError' })
  } finally {
    delete document.hidden
  }
})

test('a late revocation removes the published score without reading unrelated selectors', async t => {
  const { visit, reads, api, calls } = setup(t)
  const path = '/deliveries/' + delivery.id + '/gradebook'
  const row = { submission_id: crypto.randomUUID(), student_id: crypto.randomUUID(), student_code: '002',
    language: 'cpp', revision: 1, held: false, risk: 'low', proposed_score: 7.5 }
  reads[path] = () => [{ ...row, status: 'PUBLISHED', final_score: 8.75, publication_method: 'ADJUST' }]
  await visit('viva')
  assert.match(document.body.textContent, /8\.75/)
  calls.length = 0
  reads[path] = () => [{ ...row, status: 'PENDING_REVIEW' }]
  await act(async () => {
    await api.publish(delivery.id, row.submission_id, { revision: 1, decision: 'REVOKE' }, crypto.randomUUID())
  })
  assert.doesNotMatch(document.body.textContent, /8\.75/)
  assert.match(document.body.textContent, /Pending review/)
  assert.deepEqual(calls, [path])
})

test('a title error does not hide deliveries or allow assignment before a successful retry', async t => {
  const { reads, visit, calls } = setup(t)
  const valid = reads['/revisions']
  reads['/revisions'] = () => null
  await visit('schedule')
  assert.match(document.body.textContent, /Assignment titles unavailable/)
  assert.match(document.body.textContent, new RegExp(revision.revision_id))
  assert.doesNotMatch(document.body.textContent, /Select an assignment/)
  calls.length = 0
  reads['/revisions'] = valid
  await act(async () => { document.querySelector('[role="alert"] button').click() })
  assert.match(document.body.textContent, /Synthetic/)
  assert.deepEqual(calls, ['/revisions'])
})

test('the delivery form sees assignments and renames completed from another view', async t => {
  const { DeliveryForm } = await vite.ssrLoadModule('/src/features/lecturer/assignments/v2/DeliveryForm.tsx')
  const { api, render, reads, calls } = setup(t)
  const path = '/classes/' + room.id + '/deliveries'
  reads[path] = () => []
  await render(DeliveryForm, { revision: revision.revision_id, title: 'Synthetic' })
  await act(async () => { document.querySelector('button[aria-label="Select a class"]').click() })
  await act(async () => { document.querySelector('dialog .directory-row').click() })
  calls.length = 0
  await act(async () => { await api.createDelivery(delivery, crypto.randomUUID()) })
  assert.match(document.body.textContent, /Assign again/)
  assert.deepEqual(calls, [path])
  await act(async () => { await api.editClass(room.id, { name: 'New name' }) })
  assert.match(document.body.textContent, /New name/)
})

test('overview and library refresh after a late rename or approval', async t => {
  const { V2Overview } = await vite.ssrLoadModule('/src/app/V2Overview.tsx')
  const { default: Assignments } = await vite.ssrLoadModule('/src/features/lecturer/assignments/v2/Assignments.tsx')
  const { api, render } = setup(t)
  await render(V2Overview, { role: 'lecturer' })
  await act(async () => { await api.editClass(room.id, { name: 'New name' }) })
  assert.match(document.body.textContent, /New name/)
  await render(Assignments, { userId: 'teacher', create: false })
  assert.match(document.body.textContent, /Draft/)
  await act(async () => { await api.approveTests(revision.revision_id, { test_ids: [] }, crypto.randomUUID()) })
  assert.match(document.body.textContent, /Approved/)
})

test('a reopened classroom receives a late membership change and a rename', async t => {
  const { default: Classes } = await vite.ssrLoadModule('/src/features/classes/V2Classes.tsx')
  const { api, render, reads, calls } = setup(t)
  const path = '/classes/' + room.id + '/members'
  reads[path] = () => []
  await render(Classes, { role: 'lecturer' })
  calls.length = 0
  await act(async () => { await api.editMembers(room.id, { action: 'ADD', student_codes: ['001'] }, crypto.randomUUID()) })
  assert.match(document.body.textContent, /Member A/)
  assert.deepEqual(calls, [path])
  calls.length = 0
  await act(async () => { await api.editClass(room.id, { name: 'New name' }) })
  assert.match(document.body.textContent, /New name/)
  assert.equal(calls.includes(path), false)
})
