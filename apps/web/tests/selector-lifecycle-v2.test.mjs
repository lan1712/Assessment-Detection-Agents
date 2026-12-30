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
window.HTMLElement.prototype.scrollIntoView = () => {}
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
  const calls = [], writes = []
  const reads = {
    '/classes': () => [{ ...room, name }],
    '/revisions': () => [{ ...revision, title: 'Synthetic', version: 1, approved }],
    ['/classes/' + room.id + '/deliveries']: () => [delivery],
    ['/deliveries/' + delivery.id + '/gradebook']: () => [],
    ['/deliveries/' + delivery.id + '/jobs?limit=8']: () => ({ items: [] }),
  }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = url.slice('/api/v2'.length)
    if (init.method !== 'GET' && (path.includes('/tests/') || path.endsWith('/test-drafts'))) {
      writes.push([init.method, path])
      const response = await reads[path]()
      return response instanceof Response ? response : Response.json(response)
    }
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
  return { api, reads, visit, calls, writes, render }
}

test('a late revision refresh cannot reopen the chooser over a different dialog', async t => {
  const { api, visit, reads } = setup(t)
  await visit('schedule')
  await act(async () => document.querySelector('.delivery-assign-trigger').click())
  const pending = Promise.withResolvers()
  reads['/revisions'] = () => pending.promise
  await act(async () => { await api.approveTests(revision.revision_id, { test_ids: [] }, crypto.randomUUID()) })
  assert.equal(document.querySelector('dialog'), null)
  await act(async () => document.querySelector('.class-picker').click())
  await act(async () => pending.resolve([{ ...revision, title: 'Synthetic', version: 1, approved: true }]))
  assert.equal(document.querySelectorAll('dialog').length, 1)
  assert.match(document.querySelector('dialog').textContent, /Select class/)
})

test('a mounted selector reflects a rename and approval that finish after navigation', async t => {
  const { api, visit, calls } = setup(t)
  await visit('schedule')
  assert.match(document.body.textContent, /First class/)
  await act(async () => { await api.editClass(room.id, { name: 'Renamed class' }) })
  assert.match(document.body.textContent, /Renamed class/)
  calls.length = 0
  await act(async () => { await api.approveTests(revision.revision_id, { test_ids: [] }, crypto.randomUUID()) })
  assert.deepEqual(calls, ['/revisions'])
  await act(async () => document.querySelector('.delivery-assign-trigger').click())
  assert.match(document.body.textContent, /Select an assignment/)
  assert.match(document.querySelector('dialog').textContent, /Synthetic/)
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
  assert.ok(document.querySelector('.delivery-assign-trigger').disabled)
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

const findButton = (name, scope = document) => [...scope.querySelectorAll('button')].find(b => b.textContent.trim() === name)
const editor = () => document.querySelector('dialog.test-editor[open]')
const inputField = () => editor()?.querySelector('textarea')
async function press(name, scope) {
  const button = findButton(name, scope)
  assert.ok(button && !button.disabled, 'missing enabled action ' + name)
  await act(async () => { button.focus(); button.click() })
}
async function typeInput(value, index = 0, scope = editor()) {
  const field = scope.querySelectorAll('textarea')[index]
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(field, value)
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}

async function revisionScreen(t) {
  const { default: Assignments } = await vite.ssrLoadModule('/src/features/lecturer/assignments/v2/Assignments.tsx')
  const { api, render, reads, calls, writes } = setup(t)
  const id = revision.revision_id
  const base = '/revisions/' + id
  const path = base + '/tests'
  const a = { id: crypto.randomUUID(), input: 'case A', expected_output: '1', visibility: 'PUBLIC',
    origin: 'GEMINI', version: 1, verified: false }
  const b = { ...a, id: crypto.randomUUID(), input: 'case B' }
  const saved = { ...a, input: 'updated A', version: 2 }
  const verified = { ...a, version: 2, verified: true, verified_by: crypto.randomUUID(),
    verified_at: '2026-12-01T00:00:00Z', verification_method: 'MANUAL' }
  const pending = Promise.withResolvers()
  reads[base] = () => ({ ...revision, title: 'Synthetic', approved: false, version: 1, statement: 'Sum',
    format: 'TEXT', languages: ['cpp', 'python'].map(language => ({ language, template: '', editable_lines: [] })),
    rubric: [{ key: 'logic', description: 'Correct', max_score: 10 }] })
  const list = tests => ({ state: 'DONE', tests })
  reads[path] = () => list([a, b])
  for (const row of [a, b]) {
    reads[path + '/' + row.id] = () => pending.promise
    reads[path + '/' + row.id + '/verify'] = () => pending.promise
  }
  await render(Assignments, { userId: 'lecturer', create: false })
  async function open(details = false) {
    const link = [...document.querySelectorAll('a')].find(item => item.textContent === (details ? 'View details' : 'Synthetic'))
    assert.ok(link)
    await act(async () => link.click())
  }
  return { api, id, a, b, saved, verified, list, reads, path, pending, open, writes,
    count: () => calls.filter(p => p === path).length }
}

for (const overlap of [false, true]) {
  test('a late deletion refreshes reopened revision details once, pending GET: ' + overlap, async t => {
    const { api, id, a, list, reads, path, pending, open, count } = await revisionScreen(t)
    const slow = Promise.withResolvers()
    const old = list([{ ...a, input: 'obsolete case', verified: true }])
    reads[path] = () => overlap ? slow.promise : old
    const deletion = api.dropTest(id, a.id)
    await open(true)
    if (!overlap) assert.match(document.body.textContent, /obsolete case/)
    assert.equal(count(), 1)
    reads[path] = () => list([])
    await act(async () => { pending.resolve({ removed: true }); await deletion })
    await act(async () => slow.resolve(old))
    assert.doesNotMatch(document.body.textContent, /obsolete case/)
    assert.equal(count(), 2)
    assert.match(document.body.textContent, /No tests returned/)
    await act(async () => { await api.approveTests(id, { test_ids: [] }, crypto.randomUUID()) })
    assert.equal(count(), 3)
  })
}

for (const kind of ['edit', 'verify']) {
  for (const overlap of [false, true]) {
    test('8A late ' + kind + ' updates reopened details, pending GET: ' + overlap, async t => {
      const { api, id, a, saved, verified, list, reads, path, pending, open, count, writes } = await revisionScreen(t)
      const slow = Promise.withResolvers()
      const next = kind === 'edit' ? saved : verified
      const write = kind === 'edit' ? api.editTest(id, a.id, { ...saved, version: 1 })
        : api.verifyTest(id, a.id, { version: 1 }, crypto.randomUUID())
      if (overlap) reads[path] = () => slow.promise
      await open(true)
      assert.equal(count(), 1)
      if (!overlap) assert.match(document.body.textContent, /case A/)
      reads[path] = () => list([next])
      await act(async () => { pending.resolve({ test: next }); await write })
      await act(async () => slow.resolve(list([a])))
      assert.match(document.body.textContent, kind === 'edit' ? /updated A/ : /Verified by/)
      assert.equal(count(), overlap ? 2 : 1)
      assert.equal(writes.length, 1)
    })
  }
}

test('8A deleting another test preserves the exact editor draft during and after reload', async t => {
  const { api, id, a, b, list, reads, path, pending, open, count, writes } = await revisionScreen(t)
  const slow = Promise.withResolvers()
  const deletion = api.dropTest(id, a.id)
  await open()
  await act(async () => document.querySelectorAll('tbody tr')[1].querySelector('button').click())
  const original = inputField()
  await typeInput('typed draft')
  await typeInput('expected\noutput', 1)
  await press('Hidden', editor())
  reads[path] = () => slow.promise
  await act(async () => { pending.resolve({ removed: true }); await deletion })
  assert.equal(inputField()?.value, 'typed draft')
  assert.ok(findButton('Save changes', editor()).disabled)
  await act(async () => slow.resolve(list([b])))
  assert.ok(inputField() === original)
  assert.equal(inputField().value, 'typed draft')
  assert.equal(editor().querySelectorAll('textarea')[1].value, 'expected\noutput')
  assert.match(editor().querySelector('[aria-pressed=true]').textContent, /Hidden/)
  assert.ok(!findButton('Save changes', editor()).disabled)
  assert.equal(count(), 2)
  assert.equal(writes.length, 1)
  assert.doesNotMatch(document.body.textContent, /case A/)
})

for (const change of ['deleted', 'changed']) {
  test('8A a ' + change + ' test cannot be saved again and keeps unsaved input available for copying', async t => {
    const { api, id, a, saved, list, reads, path, pending, open, count, writes } = await revisionScreen(t)
    const write = change === 'deleted' ? api.dropTest(id, a.id) : api.editTest(id, a.id, { ...saved, version: 1 })
    await open()
    await press('Edit / Verify')
    await typeInput('my unsaved changes')
    reads[path] = () => list(change === 'deleted' ? [] : [saved])
    await act(async () => {
      pending.resolve(change === 'deleted' ? { removed: true } : { test: saved })
      await write
    })
    assert.ok(!editor())
    assert.match(document.body.textContent, /removed|changed/i)
    assert.equal(document.querySelector('textarea[readonly]')?.value, 'my unsaved changes')
    assert.ok(!findButton('Save changes'))
    assert.ok(!findButton('Verify'))
    assert.equal(writes.length, 1)
    assert.equal(count(), change === 'deleted' ? 2 : 1)
    await press('Dismiss')
    assert.ok(!document.querySelector('textarea[readonly]'))
  })
}

test('8A a removed verification target cancels the decision and cannot reopen', async t => {
  const { api, id, a, list, reads, path, pending, open, writes } = await revisionScreen(t)
  const deletion = api.dropTest(id, a.id)
  await open()
  await press('Edit / Verify')
  await press('Verify')
  assert.ok(document.querySelector('dialog.confirmation[open]'))
  reads[path] = () => list([])
  await act(async () => { pending.resolve({ removed: true }); await deletion })
  assert.ok(!editor())
  assert.ok(!document.querySelector('dialog.confirmation[open]'))
  assert.match(document.body.textContent, /removed/i)
  assert.ok(!document.querySelector('textarea[readonly]'))
  await press('Refresh tests')
  assert.ok(!editor())
  assert.equal(writes.length, 1)
})

test('8A an active editor applies its own edit and verification without extra GETs', async t => {
  const { a, saved, verified, reads, path, open, count, writes } = await revisionScreen(t)
  reads[path + '/' + a.id] = () => ({ test: saved })
  reads[path + '/' + a.id + '/verify'] = () => ({ test: { ...verified, input: saved.input, version: 3 } })
  await open()
  await press('Edit / Verify')
  await typeInput(saved.input)
  await press('Save changes')
  assert.equal(inputField().value, saved.input)
  assert.ok(!findButton('Verify', editor()).disabled)
  await press('Verify')
  await press('Verify test')
  assert.ok(!editor())
  assert.ok(!document.querySelector('textarea[readonly]'))
  assert.match(document.body.textContent, /Verified by/)
  assert.equal(count(), 1)
  assert.equal(writes.length, 2)
})

for (const code of ['STALE_TEST', 'IMMUTABLE', 'STALE_PREVIEW', 'NOT_FOUND']) {
  test('8A a rejected save preserves only my changes: ' + code, async t => {
    const { a, saved, list, reads, path, open, count, writes } = await revisionScreen(t)
    await open()
    await press('Edit / Verify')
    await typeInput('unsaved input')
    await press('Hidden', editor())
    reads[path + '/' + a.id] = () => Response.json({ code }, { status: code === 'NOT_FOUND' ? 404 : 409 })
    reads[path] = () => list(code === 'NOT_FOUND' ? [] : [saved])
    await press('Save changes')
    assert.ok(!editor())
    const copies = document.querySelectorAll('textarea[readonly]')
    assert.deepEqual([...copies].map(field => field.value), ['unsaved input'])
    assert.ok(document.activeElement === copies[0])
    assert.match(document.querySelector('dialog[open]').textContent, /Hidden/)
    await press('Dismiss')
    assert.equal(count(), 2)
    assert.deepEqual(writes, [['PATCH', path + '/' + a.id]])
  })
}

test('8A failed reload blocks an old write and keeps only changed fields', async t => {
  const { api, id, a, reads, path, pending, open, writes, count } = await revisionScreen(t)
  const deletion = api.dropTest(id, a.id)
  await open()
  await press('Edit / Verify')
  await typeInput('changed output only', 1)
  reads[path] = () => { throw new TypeError('Offline') }
  await act(async () => { pending.resolve({ removed: true }); await deletion })
  assert.ok(!editor())
  const copies = document.querySelectorAll('textarea[readonly]')
  assert.deepEqual([...copies].map(field => field.value), ['changed output only'])
  assert.ok(document.activeElement === copies[0])
  assert.equal(writes.length, 1)
  assert.equal(count(), 2)
})

test('8A a late write cannot overwrite a newer version, restore a removed test or cross revisions', async t => {
  const { api, id, a, b, saved, list, reads, path, pending, open, count, writes } = await revisionScreen(t)
  const other = crypto.randomUUID()
  const otherPath = '/revisions/' + other + '/tests/' + b.id
  reads[otherPath] = () => pending.promise.then(() => ({ test: { ...saved, id: b.id } }))
  const absent = crypto.randomUUID()
  reads[path + '/' + absent] = () => pending.promise.then(() => ({ test: { ...saved, id: absent } }))
  const changes = [api.editTest(id, a.id, a), api.editTest(other, b.id, b), api.editTest(id, absent, a)]
  reads[path] = () => list([{ ...a, version: 3, input: 'newest A' }, b])
  await open(true)
  await act(async () => { pending.resolve({ test: saved }); await Promise.all(changes) })
  assert.match(document.body.textContent, /newest A/)
  assert.match(document.body.textContent, /case B/)
  assert.doesNotMatch(document.body.textContent, /updated A/)
  assert.equal(count(), 1)
  assert.equal(writes.length, 3)
})

test('8A GET and edit resolving in the same turn display the latest test', async t => {
  const { api, id, a, saved, list, reads, path, pending, open, count } = await revisionScreen(t)
  const slow = Promise.withResolvers()
  reads[path] = () => slow.promise
  const write = api.editTest(id, a.id, a)
  await open(true)
  reads[path] = () => list([saved])
  await act(async () => {
    slow.resolve(list([a]))
    pending.resolve({ test: saved })
    await write
  })
  assert.match(document.body.textContent, /updated A/)
  assert.ok(count() === 1 || count() === 2)
})

test('8A rechecking the same version clears the old verification prompt and requires a fresh decision', async t => {
  const { api, id, a, b, list, reads, path, pending, open, count, writes } = await revisionScreen(t)
  const slow = Promise.withResolvers()
  const deletion = api.dropTest(id, b.id)
  await open()
  await press('Edit / Verify')
  await press('Verify')
  reads[path] = () => slow.promise
  await act(async () => { pending.resolve({ removed: true }); await deletion })
  assert.ok(!document.querySelector('dialog.confirmation[open]'))
  assert.ok(findButton('Verify', editor()).disabled)
  await act(async () => slow.resolve(list([a])))
  assert.ok(!findButton('Verify', editor()).disabled)
  assert.ok(!document.querySelector('dialog.confirmation[open]'))
  assert.equal(count(), 2)
  assert.deepEqual(writes, [['DELETE', path + '/' + b.id]])
})

test('8A closing a view or cancelling the session stops late write notifications', async t => {
  const { api, id, a, saved, pending, reads, path } = await revisionScreen(t)
  const received = []
  const listen = name => api.onTestsChange(id, () => received.push('refresh'), () => received.push(name))
  const stop = listen('old view')
  const write = api.editTest(id, a.id, a)
  stop()
  listen('current view')
  pending.resolve({ test: saved })
  await write
  assert.deepEqual(received, ['current view'])
  const late = Promise.withResolvers()
  reads[path + '/' + a.id] = () => late.promise
  const next = api.editTest(id, a.id, saved)
  api.cancelReads()
  late.resolve({ test: { ...saved, version: 3 } })
  await next
  assert.deepEqual(received, ['current view'])
})

for (const [kind, limit] of [['Gemini edit', 2048], ['manual creation', 4096]]) {
  for (const [index, key] of ['input', 'expected_output'].entries()) {
    test('P3-06 ' + kind + ' validates ' + key + ' before writing and keeps pasted text', async t => {
      const { id, a, saved, reads, path, open, writes } = await revisionScreen(t)
      const manual = limit === 4096
      const target = manual ? '/revisions/' + id + '/test-drafts' : path + '/' + a.id
      const action = manual ? 'Add test case' : 'Save changes'
      const exact = '😀' + 'x'.repeat(limit - 2)
      reads[target] = () => manual ? { id: crypto.randomUUID(), verified: false }
        : { test: { ...saved, [key]: exact } }
      await open()
      await press(manual ? 'Add test' : 'Edit / Verify')
      const scope = manual ? document.querySelector('form.manual-tests') : editor()
      if (manual) await typeInput('other', 1 - index, scope)
      const field = scope.querySelectorAll('textarea')[index]
      const actionButton = findButton(action, scope)
      for (const [value, message] of [[exact + ' ', /limit/i], ['a\0b', /NUL/], ['   ', /required/i]]) {
        await typeInput(value, index, scope)
        assert.ok(actionButton.disabled, 'invalid value must block ' + action)
        if (manual) await act(async () => {
          scope.dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }))
        })
        else assert.ok(findButton('Verify', scope).disabled)
        assert.deepEqual(writes, [])
        assert.equal(field.value, value)
        assert.equal(field.getAttribute('aria-invalid'), 'true')
        assert.match(document.getElementById(field.getAttribute('aria-describedby')).textContent, message)
      }
      assert.equal(field.hasAttribute('maxlength'), false, 'native clipping loses pasted text')
      await typeInput(exact, index, scope)
      assert.notEqual(field.getAttribute('aria-invalid'), 'true')
      assert.ok(document.getElementById(field.getAttribute('aria-describedby')).textContent.includes(String(limit)))
      await press(action, scope)
      assert.deepEqual(writes, [[manual ? 'POST' : 'PATCH', target]])
      const body = JSON.parse(fetch.mock.calls.find(call => call.arguments[0].endsWith(target)
        && call.arguments[1].method !== 'GET').arguments[1].body)
      assert.equal((manual ? body.manual : body)[key], exact)
    })
  }
}

test('P3-06 Verify checks the saved Gemini fields even when the editor is unchanged', async () => {
  const { testActions } = await import('../src/features/lecturer/assignments/v2/model.ts')
  for (const key of ['input', 'expected_output']) {
    for (const value of ['x'.repeat(2049), 'a\0b']) {
      const row = { input: 'in', expected_output: 'out', visibility: 'PUBLIC', verified: false, [key]: value }
      assert.deepEqual(testActions(row, row), { save: false, verify: false })
    }
  }
})
