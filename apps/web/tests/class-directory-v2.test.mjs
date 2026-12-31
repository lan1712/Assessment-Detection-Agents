import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { createServer } from 'vite'
import { act, createElement as h } from 'react'
import { MemoryRouter, Routes, Route, useLocation, useNavigate } from 'react-router'

const dom = new JSDOM('<main></main>', { url: 'http://localhost/', pretendToBeVisual: true })
const { window } = dom
Object.assign(globalThis, { window, document: window.document, Element: window.Element,
  HTMLAnchorElement: window.HTMLAnchorElement, IS_REACT_ACT_ENVIRONMENT: true })
window.HTMLElement.prototype.scrollIntoView = () => {}
window.HTMLDialogElement.prototype.showModal = function () { this.open = true }
window.HTMLDialogElement.prototype.close = function () { this.open = false }
const { createRoot } = await import('react-dom/client')
const vite = await createServer({ configFile: false, envDir: false,
  define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') }, server: { middlewareMode: true, hmr: false, watch: null } })
after(async () => { await vite.close(); window.close() })
const { createV2Client } = await vite.ssrLoadModule('/src/shared/api/v2/client.ts')
const { V2Overview } = await vite.ssrLoadModule('/src/app/V2Overview.tsx')
const { default: Classes } = await vite.ssrLoadModule('/src/features/classes/V2Classes.tsx')

const all = selector => [...document.querySelectorAll(selector)]
const text = () => document.body.textContent
const rows = () => all('[aria-label="Class list"] button')
const people = () => all('table[aria-label="Students"] tbody tr')
const field = index => all('input[type=search]')[index]
const button = name => all('button,a').find(b => (b.getAttribute('aria-label') || b.textContent.trim()) === name)
async function click(b) {
  assert.ok(b, 'action must be available')
  await act(async () => b.click())
}
async function input(el, value) {
  assert.ok(el, 'input must be available')
  const proto = el instanceof window.HTMLTextAreaElement ? window.HTMLTextAreaElement : window.HTMLInputElement
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}

async function mount(t, { size = 100, count = 100, mobile = false, url = '/lecturer/classes', fail = false } = {}) {
  window.matchMedia = query => ({ matches: query.includes('max-width') ? mobile : !mobile,
    addEventListener() {}, removeEventListener() {} })
  const rooms = Array.from({ length: size }, (_, i) => ({
    id: '00000000-0000-4000-8000-' + String(i + 1).padStart(12, '0'),
    name: i === 10 ? 'X'.repeat(160) : i === 97 ? 'Điện tử 098' : i === 1 || i === 2 ? 'Duplicate' : 'Class ' + (i + 1),
  }))
  let members = Array.from({ length: count }, (_, i) => ({ student_id: 'id' + i,
    student_code: String(i + 1).padStart(5, '0'), display_name: i === 97 ? 'Đinh Minh Châu' : 'Student ' + (i + 1) }))
  const calls = [], writes = []
  let changed, saved
  const api = {
    onClassesChange: () => () => {},
    onRevisionsChange: () => () => {},
    onGradebookChange: () => () => {}, onScheduleChange: () => () => {},
    async listRevisions() { return [] },
    async listDeliveries() { return [] },
    onClassSaved(fn) { saved = fn; return () => { saved = undefined } },
    onMembersChange(id, fn) { changed = fn; return () => { changed = undefined } },
    async listClasses() { calls.push('classes'); return rooms },
    async listMembers(id) {
      calls.push(id)
      if (fail) { fail = false; throw new TypeError() }
      return members
    },
    async createClass({ name }) {
      const next = { id: crypto.randomUUID(), name }
      saved(next)
      return next
    },
    async editMembers(id, body) {
      writes.push([id, body])
      members = members.filter(m => !body.student_codes.includes(m.student_code))
      changed()
      return { affected: 1 }
    },
  }
  return { calls, rooms, writes, ...await renderDirectory(t, api, [url]) }
}

async function renderDirectory(t, api, entries) {
  const root = createRoot(document.querySelector('main'))
  t.after(async () => { await act(async () => root.unmount()) })
  const props = { api, role: 'lecturer' }
  let location, navigate
  function ReadLocation() {
    location = useLocation()
    navigate = useNavigate()
    return null
  }
  await act(async () => root.render(h(MemoryRouter, { initialEntries: entries }, h(ReadLocation), h(Routes, null,
    h(Route, { path: '/lecturer', element: h(V2Overview, props) }),
    h(Route, { path: '/lecturer/classes', element: h(Classes, props) })))))
  return { location: () => location, go: to => act(async () => { navigate(to) }) }
}

test('lecturer options keep unavailable class deletion separate from member removal', async t => {
  const { calls, writes, rooms } = await mount(t)
  const start = calls.length
  await click(button('Class options for Class 1'))
  const unavailable = document.querySelector('.class-options button:disabled')
  assert.match(unavailable?.textContent ?? '', /Delete class/)
  assert.equal(unavailable, document.querySelector('.class-options > :last-child'))
  await click(unavailable)
  assert.equal(document.querySelector('.class-options a').getAttribute('href'), '/lecturer/deliveries?class=' + rooms[0].id)
  assert.equal(document.querySelectorAll('.class-options a').length, 2)
  await click(button('Close'))
  assert.equal(people().length, 20)
  assert.equal(calls.length, start)
  assert.deepEqual(writes, [])
})

test('Invite is beside class options and asks before issuing a new code', async t => {
  const { calls, writes } = await mount(t, { count: 0 })
  const start = calls.length
  const invite = button('Invite')
  assert.ok(invite && invite.nextElementSibling === button('Class options for Class 1'))
  await click(invite)
  assert.match(text(), /replaces the previous code immediately/)
  await click(button('Cancel'))
  assert.ok(button('Add students'))
  assert.equal(calls.length, start)
  assert.deepEqual(writes, [])
})

const directory = '/lecturer/classes'
const first = { id: crypto.randomUUID(), name: 'Algorithms' }
const second = { id: crypto.randomUUID(), name: 'Databases' }
const openClass = room => directory + '?class=' + room.id

// Hold only the write response. The v2 client owns invalidation and saved-class events.
async function pendingClassSave(t, method, { mobile = false, extra = 0, entries = ['/lecturer', directory] } = {}) {
  window.matchMedia = () => ({ matches: mobile, addEventListener() {}, removeEventListener() {} })
  const wait = Promise.withResolvers()
  const calls = []
  let rooms = [first, second, ...Array.from({ length: extra }, (_, i) =>
    ({ id: crypto.randomUUID(), name: 'Extra ' + i }))]
  const saved = { id: method === 'POST' ? crypto.randomUUID() : first.id, name: 'New name' }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = url.slice('/api/v2'.length)
    calls.push(init.method + ' ' + path)
    if (init.method === 'GET') return Response.json(path === '/classes' ? rooms : [])
    const error = await wait.promise
    if (error === 'saved-but-wrong') rooms = method === 'POST' ? [saved, ...rooms] : [saved, second]
    if (error === 'wrong' || error === 'saved-but-wrong')
      return Response.json({ ...saved, id: second.id, name: 'Wrong class' })
    if (error) return Response.json({ code: 'UNAVAILABLE' }, { status: 503 })
    rooms = method === 'POST' ? [saved, ...rooms] : [saved, second]
    return Response.json(saved, { status: method === 'POST' ? 201 : 200 })
  })
  const browser = await renderDirectory(t, createV2Client('synthetic'), entries)
  if (method === 'POST') await click(button('Create class'))
  else {
    await click(button('Class options for ' + first.name))
    await click(button('Rename class'))
  }
  await input(document.querySelector('dialog input'), saved.name)
  const submit = document.querySelector('dialog button[type=submit]')
  await act(async () => { submit.click(); submit.click() })
  assert.deepEqual(calls.filter(c => !c.startsWith('GET ')),
    [method === 'POST' ? 'POST /classes' : 'PATCH /classes/' + first.id])
  assert.ok(submit.disabled)
  return { ...browser, saved, calls, finish: error => act(async () => { wait.resolve(error) }) }
}

for (const method of ['POST', 'PATCH']) {
  test(method + ' after Back updates Overview without navigating back into Classrooms', async t => {
    const { go, location, calls, finish, saved } = await pendingClassSave(t, method)
    await go(-1)
    const overview = location()
    assert.equal(overview.pathname, '/lecturer')
    await input(field(0), 'New name')
    const start = calls.length
    await finish()
    assert.equal(location().key, overview.key)
    assert.equal(location().pathname, '/lecturer')
    assert.equal(field(0).value, 'New name')
    assert.match(text(), /New name/)
    assert.deepEqual(calls.slice(start), method === 'POST' ? ['GET /classes', 'GET /classes/' + saved.id + '/deliveries'] : ['GET /classes'])
    await go(1)
    assert.equal(location().pathname, directory)
    assert.equal(rows()[0].textContent, 'New name')
    assert.equal(document.querySelector('.class-toast').textContent, '')
  })

  test(method + ' cannot replace the selected class or its search after navigation within Classrooms', async t => {
    const { go, location, calls, finish } = await pendingClassSave(t, method)
    await go(openClass(second))
    const current = location()
    await input(field(0), 'data')
    const start = calls.length
    await finish()
    assert.equal(location().key, current.key)
    assert.equal(location().search, '?class=' + second.id)
    assert.equal(field(0).value, 'data')
    assert.equal(document.querySelector('.directory-title h2').textContent, second.name)
    assert.equal(document.querySelector('.class-toast').textContent, '')
    assert.ok(!document.querySelector('dialog'))
    await input(field(0), '')
    assert.equal(rows()[0].textContent, 'New name')
    assert.deepEqual(calls.slice(start), [])
  })

  test(method + ' still selects the saved class once when the original dialog is current', async t => {
    const { calls, location, saved, finish } = await pendingClassSave(t, method)
    const start = calls.length
    await finish()
    assert.equal(location().search, '?class=' + saved.id)
    assert.equal(document.querySelector('.directory-title h2').textContent, saved.name)
    assert.equal(document.querySelector('.class-toast').textContent, method === 'POST' ? 'Class created.' : 'Class renamed.')
    assert.ok(!document.querySelector('dialog'))
    assert.deepEqual(calls.slice(start), method === 'POST' ? ['GET /classes/' + saved.id + '/members'] : [])
  })
}

test('a late create cannot select its roster after Back and Forward into a new create dialog', async t => {
  const { go, calls, location, finish } = await pendingClassSave(t, 'POST')
  await go(-1)
  await go(1)
  const current = location()
  await click(button('Create class'))
  const draft = document.querySelector('dialog input')
  await input(draft, 'Still editing')
  const start = calls.length
  await finish()
  assert.equal(location().key, current.key)
  assert.equal(location().search, '')
  assert.ok(draft.isConnected && !draft.disabled)
  assert.equal(draft.value, 'Still editing')
  assert.ok(document.activeElement === draft)
  assert.equal(document.querySelector('.directory-title h2').textContent, first.name)
  assert.equal(rows()[0].textContent, 'New name')
  assert.deepEqual(calls.slice(start), [])
})

test('Back from mobile rename stays on the class list while the stored name updates', async t => {
  const { go, location, calls, finish } = await pendingClassSave(t, 'PATCH', {
    mobile: true, entries: [directory, openClass(first)],
  })
  await go(-1)
  const start = calls.length
  await finish()
  assert.equal(location().search, '')
  assert.equal(rows()[0].textContent, 'New name')
  assert.ok(!document.querySelector('.directory-roster'))
  assert.deepEqual(calls.slice(start), [])
})

test('Back from a filtered mobile rename returns focus to search if the focused class disappears', async t => {
  const { go, location, calls, finish } = await pendingClassSave(t, 'PATCH', {
    mobile: true, entries: [directory, { pathname: directory, search: '?class=' + first.id, state: { classFilter: 'Algo' } }],
  })
  await go(-1)
  assert.ok(document.activeElement === rows()[0])
  const start = calls.length
  await finish()
  assert.equal(location().search, '')
  assert.equal(field(0).value, 'Algo')
  assert.equal(rows().length, 0)
  assert.ok(document.activeElement === field(0), 'keep keyboard focus in the class list')
  assert.deepEqual(calls.slice(start), [])
})

test('a late error cannot put an error message in a new dialog or steal its focus', async t => {
  const { go, finish, calls } = await pendingClassSave(t, 'PATCH')
  await go(openClass(second))
  await click(button('Create class'))
  const draft = document.querySelector('dialog input')
  await input(draft, 'Another class')
  const start = calls.length
  await finish(true)
  assert.ok(document.activeElement === draft)
  assert.equal(draft.value, 'Another class')
  assert.equal(document.querySelector('dialog [role=alert]').textContent, '')
  assert.equal(document.querySelector('.directory-title h2').textContent, second.name)
  assert.deepEqual(calls.slice(start), [])
})

test('a late create does not auto-open a roster if the current filter previously had no matches', async t => {
  const url = { pathname: directory, state: { classFilter: 'New name' } }
  const { go, calls, finish, location } = await pendingClassSave(t, 'POST', { entries: ['/lecturer', url] })
  await go(-1)
  await go(1)
  assert.equal(rows().length, 0)
  button('Clear search').focus()
  const start = calls.length
  await finish()
  assert.equal(rows().length, 1)
  assert.equal(location().search, '')
  assert.equal(field(0).value, 'New name')
  assert.equal(rows()[0].getAttribute('aria-pressed'), 'false')
  assert.ok(document.activeElement === field(0), 'restore focus when Clear search disappears')
  assert.deepEqual(calls.slice(start), [])
})

test('navigating to the same class via a new history entry retires the original rename dialog', async t => {
  const { go, location, calls, finish } = await pendingClassSave(t, 'PATCH', { entries: [openClass(first)] })
  await go(openClass(first))
  const current = location()
  assert.ok(!document.querySelector('dialog'))
  await click(button('Class options for ' + first.name))
  await click(button('Rename class'))
  const draft = document.querySelector('dialog input')
  await input(draft, 'Another draft')
  const start = calls.length
  await finish()
  assert.equal(location().key, current.key)
  assert.ok(draft.isConnected)
  assert.equal(draft.value, 'Another draft')
  assert.ok(document.activeElement === draft)
  assert.deepEqual(calls.slice(start), [])
})

test('overview ignores retired reads, rejects foreign deliveries and keeps revoked grades visible', async t => {
  const pending = Promise.withResolvers()
  const seen = []
  const noop = () => () => {}
  const rooms = Array.from({length: 6}, (_, i) => ({id: 'c'+i, name: 'Section '+i}))
  const api = {
    onClassesChange: noop, onRevisionsChange: noop, onScheduleChange: noop, onGradebookChange: noop,
    async listClasses() { return rooms }, async listRevisions() { return [] },
    async listDeliveries(id) {
      if (id === 'c0') return pending.promise
      if (id === 'c5') return [{id:'archived', class_id:id, revision_id:'r1', status:'COMPLETED'}]
      return []
    },
    async gradebook(id) {
      seen.push(id)
      return ['PENDING_REVIEW','MEET_LECTURER','FAILED','HELD','PUBLISHED'].map(status => ({status}))
    },
  }
  await renderDirectory(t, api, ['/lecturer'])
  await input(field(0), 'Section 5')
  await click(button('Section 5'))
  await act(async () => pending.resolve([{id:'late',class_id:'c0',status:'GRADING'}]))
  assert.deepEqual(seen, ['archived'])
  assert.deepEqual(all('.ld-stats strong').map(n => n.textContent), ['0','1','1','0 / 1'])
  assert.match(all('.ld-queue a')[1].href, /similarity-viva\?class=c5&delivery=archived/)
  api.listDeliveries = async () => [{id:'wrong',class_id:'c0',status:'GRADING'}]
  await click(button('Refresh'))
  assert.deepEqual(seen, ['archived'])
  assert.equal(all('.ld-queue a').length, 0)
  assert.equal(all('.ld-stats strong')[0].textContent, '—')
  assert.ok(document.querySelector('.ld-warning'))
})

test('overview deadlines follow the selected zone, with manual and automatic grading separate', async () => {
  const { schedule, latest } = await vite.ssrLoadModule('/src/features/lecturer/overview/workload.ts')
  const now = Date.parse('2026-12-30T15:30:00Z')
  const open = { status: 'OPEN', opens_at: '2026-12-30T12:00:00Z', deadline_at: '2026-12-30T16:30:00Z' }
  const manual = { status: 'CLOSED', mode:'MANUAL', deadline_at: '2026-12-30T15:00:00Z' }
  const rows = [open, manual, {...manual, mode:'AUTO'}]
  assert.deepEqual(schedule(rows, now, 'Asia/Ho_Chi_Minh').due, [open])
  assert.deepEqual(schedule(rows, now, 'Asia/Singapore').due, [])
  assert.deepEqual(schedule(rows, now, 'UTC').checks, [manual])
  assert.deepEqual(latest([3,1,2].map(version => ({assessment_id:'a',version}))), [{assessment_id:'a',version:3}])
})

test('overview bounds both GETs and rows and scopes grade links', async t => {
  const rooms = Array.from({ length: 100 }, (_, i) => ({ id: 'room'+i, name: 'Room '+i }))
  const revisions = Array.from({ length: 100 }, (_, i) => ({
    title: 'X'.repeat(200), version: i+1, revision_id: 'rev'+i, assessment_id: 'task'+(i%20), approved: true,
  }))
  const requests = []
  const noop = () => () => {}
  const api = {
    onClassesChange: noop, onRevisionsChange: noop, onScheduleChange: noop, onGradebookChange: noop,
    async listClasses() { return rooms }, async listRevisions() { return revisions },
    async listDeliveries(id) {
      requests.push(id)
      return Array.from({ length: 40 }, (_, i) => ({
        class_id: id, id: id+'job'+i, status: 'CLOSED', mode: 'MANUAL', revision_id: 'rev'+i,
        deadline_at: new Date(Date.now()-100000).toISOString(),
      }))
    },
    async gradebook(id) { requests.push(id); return [{ status: 'SUBMITTED' }] },
  }
  await renderDirectory(t, api, ['/lecturer'])
  assert.equal(requests.length, 10)
  assert.equal(all('.ld-queue a').length, 5)
  assert.equal(all('.ld-library .ld-row').length, 5)
  assert.match(all('.ld-queue a')[0].href, /gradebook\?class=room0&delivery=room0job0/)
  await input(field(0), 'Room 98')
  assert.equal(requests.length, 10)
  await click(button('Room 98'))
  assert.equal(requests.length, 16)
  assert.match(button('View class schedule →').href, /lecturer\/deliveries\?class=room98$/)
  assert.match(all('.ld-queue a')[0].href, /class=room98&delivery=room98job0/)
})

test('overview searches every room, shows at most five and passes the filter to Manage classes', async t => {
  await mount(t, { url: '/lecturer' })
  assert.equal(all('a[href*="?class="]').length, 5)
  await input(field(0), 'dien tu')
  assert.equal(all('a[href*="?class="]').length, 1)
  await click(button('Manage classes (1)'))
  assert.equal(field(0).value, 'dien tu')
  assert.equal(rows().length, 1)
  assert.match(rows()[0].textContent, /098/)
})

test('two pagers are independent and searching every student or class costs no additional GET', async t => {
  const { calls, rooms } = await mount(t)
  assert.equal(rows().length, 10)
  assert.equal(people().length, 20)
  assert.match(rows()[1].textContent, /Duplicate · ID 000002/)
  assert.equal(rows()[1].querySelector('.room-id').textContent.trim(), '· ID 000002')
  await click(button('Next student page'))
  assert.match(people()[0].textContent, /00021/)
  await input(field(1), 'dinh  minh chau')
  assert.equal(people().length, 1)
  assert.match(people()[0].textContent, /00098/)
  await input(field(1), '00002')
  assert.equal(people().length, 1)
  await input(field(0), 'dien tu')
  assert.equal(rows().length, 1)
  assert.ok(!button('Add students') || button('Add students').closest('[hidden]'))
  assert.deepEqual(calls, ['classes', rooms[0].id])
  await click(rows()[0])
  assert.equal(field(1).value, '')
  assert.equal(calls.at(-1), rooms[97].id)
  await input(field(0), '')
  assert.equal(rows()[7].getAttribute('aria-pressed'), 'true')
  assert.equal(calls.length, 3)
})

test('mobile opens only the list, returns to the same page and keeps focus on the class', async t => {
  const { calls, rooms } = await mount(t, { mobile: true, size: 11 })
  assert.deepEqual(calls, ['classes'])
  assert.equal(rows().some(b => b.getAttribute('aria-pressed') === 'true'), false)
  await click(button('Next class page'))
  assert.equal(rows().length, 1)
  await click(rows()[0])
  assert.deepEqual(calls, ['classes', rooms[10].id])
  await click(button('All classes'))
  assert.equal(rows().length, 1)
  assert.equal(document.activeElement, rows()[0])
})

test('an inaccessible class ID never silently loads the first roster', async t => {
  const { calls } = await mount(t, { url: '/lecturer/classes?class=missing' })
  assert.deepEqual(calls, ['classes'])
  assert.match(text(), /class.*unavailable|class.*no longer available/i)
  assert.equal(button('Add students'), undefined)
})

test('roster retry is isolated from the classes list, including empty rosters', async t => {
  const { calls, rooms } = await mount(t, { size: 1, count: 0, fail: true })
  assert.match(text(), /Could not load students/)
  await click(button('Retry'))
  assert.deepEqual(calls, ['classes', rooms[0].id, rooms[0].id])
  assert.match(text(), /No students yet/)
})

test('creating the first class opens its roster', async t => {
  const { calls } = await mount(t, { size: 0 })
  assert.deepEqual(calls, ['classes'])
  await click(button('Create class'))
  await input(document.querySelector('dialog input'), 'Algorithms')
  await click(document.querySelector('dialog button[type=submit]'))
  assert.equal(rows().length, 1)
  assert.match(rows()[0].textContent, /Algorithms/)
  assert.equal(calls.length, 2)
})

test('rejects 41 codes without posting and removes the correct last student of page two', async t => {
  const { rooms, calls, writes } = await mount(t, { count: 21, size: 10 })
  await click(button('Add students'))
  await input(document.querySelector('dialog textarea'), Array.from({ length: 41 }, (_, i) => i).join(','))
  await click(document.querySelector('dialog button[type=submit]'))
  assert.equal(writes.length, 0)
  assert.match(document.querySelector('dialog [role=alert]').textContent, /40/)
  await click(button('Cancel'))
  await click(button('Next student page'))
  await click(people()[0].querySelector('button'))
  await click(document.querySelector('dialog button[type=submit]'))
  assert.deepEqual(writes, [[rooms[0].id, { action: 'REMOVE', student_codes: ['00021'] }]])
  assert.equal(people().length, 20)
  assert.equal(calls.length, 3)
  assert.equal(document.activeElement, people().at(-1).querySelector('button'))
})

test('a mobile deep link returns to the originating class even on the last page', async t => {
  const id = '00000000-0000-4000-8000-000000000011'
  const { calls } = await mount(t, { size: 11, mobile: true, url: '/lecturer/classes?class=' + id })
  assert.equal(document.querySelector('.directory-title h2').textContent.length, 160)
  await click(button('All classes'))
  assert.deepEqual(calls, ['classes', id])
  assert.equal(rows().length, 1)
  assert.equal(document.activeElement, rows()[0])
})

test('creating while filtered clears stale history state for the new class', async t => {
  const { location } = await mount(t)
  await input(field(0), 'no matches')
  await click(button('Create class'))
  await input(document.querySelector('dialog input'), 'New class')
  await click(document.querySelector('dialog button[type=submit]'))
  assert.equal(field(0).value, '')
  assert.equal(location().state.classFilter, '')
  assert.equal(rows()[0].textContent, 'New class')
})

for (const count of [19, 20, 21]) {
  test('student page boundary at ' + count, async t => {
    const { calls } = await mount(t, { size: 10, count })
    assert.equal(rows().length, 10)
    assert.equal(button('Next class page'), undefined)
    assert.equal(people().length, Math.min(20, count))
    assert.equal(!!button('Next student page'), count > 20)
    if (count > 20) {
      await click(button('Next student page'))
      assert.equal(people().length, 1)
    }
    assert.equal(calls.length, 2)
  })
}


test('mobile list starts unselected and replacing an invalid link does not restore it on Back', async t => {
  const { calls, rooms } = await mount(t, { mobile: true, url: '/lecturer/classes?class=missing' })
  await click(rows()[1])
  await click(button('All classes'))
  assert.doesNotMatch(text(), /no longer available/i)
  assert.equal(document.activeElement, rows()[1])
  assert.deepEqual(calls, ['classes', rooms[1].id])
})

test('missing links also report the error when there are no available classes', async t => {
  await mount(t, { size: 0, url: '/lecturer/classes?class=missing' })
  assert.match(text(), /no longer available/i)
  assert.match(text(), /No classes yet/)
})

test('editing an initially empty filter does not open a roster on every change', async t => {
  const { calls } = await mount(t, { url: { pathname: '/lecturer/classes', state: { classFilter: 'no matches' } } })
  await input(field(0), 'class')
  await input(field(0), 'class 4')
  assert.deepEqual(calls, ['classes'])
})


test('an expired invitation reports the error at the class code field and allows a retry', async t => {
  const { ApiError } = await vite.ssrLoadModule('/src/shared/api/errors.ts')
  const root = createRoot(document.querySelector('main'))
  t.after(async () => { await act(async () => root.unmount()) })
  let attempts = 0
  const api = {
    async joinClass() {
      if (++attempts === 1) throw new ApiError('private', 404)
      return { name: 'Test class' }
    },
  }
  await act(async () => root.render(h(MemoryRouter, null, h(Classes, { api, role: 'student' }))))
  const code = document.querySelector('input')
  await input(code, 'expired')
  await click(button('Join class'))
  assert.match(document.getElementById(code.getAttribute('aria-describedby'))?.textContent ?? '', /invalid or expired/)
  assert.equal(code.getAttribute('aria-invalid'), 'true')
  assert.equal(document.activeElement, code)
  await input(code, 'second')
  await click(button('Join class'))
  assert.equal(code.value, '')
  assert.equal(attempts, 2)
  assert.match(text(), /You joined Test class/)
  assert.equal(document.querySelector('[role=alert]'), null)
})

for (const method of ['POST', 'PATCH']) {
  test(method + ' mismatched class response refreshes the directory once and keeps the current URL', async t => {
    const { calls, location, finish } = await pendingClassSave(t, method)
    const before = location().search
    await finish('wrong')
    assert.equal(location().search, before)
    assert.equal(calls.filter(c => c === 'GET /classes').length, 2)
    assert.equal(calls.filter(c => !c.startsWith('GET ')).length, 1)
    assert.doesNotMatch(text(), /Class created|Class renamed|Wrong class/)
    assert.match(text(), /Could not confirm/)
  })
}

test('a late mismatched create rechecks classes without resetting the page reached after navigation', async t => {
  const { go, calls, location, finish } = await pendingClassSave(t, 'POST', { extra: 9 })
  await go(directory)
  await click(button('Next class page'))
  const before = location().key
  assert.equal(rows()[0].textContent, 'Extra 8')
  await finish('wrong')
  assert.equal(location().key, before)
  assert.equal(calls.filter(c => c === 'GET /classes').length, 2)
  assert.equal(rows()[0].textContent, 'Extra 8')
})

for (const method of ['POST', 'PATCH']) {
  for (const reopen of [true, false]) {
    test('P3-08 ' + method + ' rechecks a mismatched response after leaving for ' +
      (reopen ? 'a reopened directory' : 'Overview'), async t => {
      const { calls, go, location, finish, saved } = await pendingClassSave(t, method)
      await go(-1)
      if (reopen) await go(1)
      await input(field(0), 'New name')
      const before = location().key
      const start = calls.length
      await finish('saved-but-wrong')
      assert.deepEqual(calls.slice(start), !reopen && method === 'POST' ? ['GET /classes', 'GET /classes/' + saved.id + '/deliveries'] : ['GET /classes'])
      assert.equal(location().key, before)
      assert.equal(field(0).value, 'New name')
      assert.match(text(), /New name/)
      assert.doesNotMatch(text(), /Wrong class|Class created|Class renamed/)
      assert.equal(calls.filter(c => !c.startsWith('GET ')).length, 1)
    })
  }
}

test('P3-08 a reopened unfiltered directory keeps its selected roster after an uncertain create', async t => {
  const { calls, go, finish } = await pendingClassSave(t, 'POST')
  await go(-1)
  await go(1)
  const active = () => document.querySelector('.directory-title h2').textContent
  assert.equal(active(), first.name)
  const before = calls.length
  await finish('saved-but-wrong')
  assert.equal(rows()[0].textContent, 'New name')
  assert.equal(active(), first.name)
  assert.deepEqual(calls.slice(before), ['GET /classes'])
})
