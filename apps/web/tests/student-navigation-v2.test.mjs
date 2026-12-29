import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act, createElement as h } from 'react'
import { createMemoryRouter, RouterProvider, Outlet, useParams } from 'react-router'
import { createServer } from 'vite'

const { window } = new JSDOM('<main></main>', { url: 'http://localhost/', pretendToBeVisual: true })
Object.assign(globalThis, { window, document: window.document, sessionStorage: window.sessionStorage,
  Element: window.Element, HTMLAnchorElement: window.HTMLAnchorElement, IS_REACT_ACT_ENVIRONMENT: true })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: window.navigator })
window.HTMLElement.prototype.scrollIntoView = () => {}
const { createRoot } = await import('react-dom/client')
const vite = await createServer({ configFile: false, envDir: false,
  server: { middlewareMode: true, hmr: false, watch: null } })
after(async () => { await vite.close(); window.close() })
const { ListNavigation } = await vite.ssrLoadModule('/src/shared/components/PagedResults.tsx')
const { StudentCatalog } = await vite.ssrLoadModule('/src/features/student/assignments/StudentCatalog.tsx')
const { default: Submission } = await vite.ssrLoadModule('/src/features/student/submissions/V2Submission.tsx')
const { default: Results } = await vite.ssrLoadModule('/src/features/student/results/V2Results.tsx')

const assignments = '/student/assignments'
const results = '/student/results'
const link = label => [...document.querySelectorAll('a')].find(a => a.textContent.trim() === label)
async function follow(label) {
  const target = link(label)
  assert.ok(target, 'missing link ' + label)
  await act(async () => { target.focus(); target.click() })
}

async function mount(t, initial, overrides = {}) {
  const deliveries = Array.from({ length: 10 }, (_, i) => ({
    id: 'delivery-' + (i + 1), revision_id: 'revision-' + i, class_id: 'class', revision: 1,
    status: 'OPEN', opens_at: '2025-01-01T00:00:00Z', deadline_at: '2099-01-' + String(i + 10) + 'T00:00:00Z',
  }))
  const reads = []
  const api = {
    myDeliveries: async () => { reads.push('list'); return deliveries },
    openAssignment: async id => {
      reads.push('problem')
      return { title: 'Task ' + id.split('-')[1], statement: 'Add two numbers.', format: 'TEXT',
        languages: [{ language: 'cpp', template: '', editable_lines: [] }], public_tests: [] }
    },
    mySubmission: async () => {
      reads.push('receipt')
      return { submission_id: 'synthetic-receipt', language: 'cpp', accepted_at: '2026-01-01T00:00:00Z' }
    },
    myResult: async () => { reads.push('result'); return { status: 'PUBLISHED', final_score: 8, ai_feedback: 'Public' } },
    onStudentSubmitted: () => () => {}, onStudentCatalogChange: () => () => {},
  }
  Object.assign(api, overrides)
  function Receipt() { return h(Submission, { api, userId: 'student', id: useParams().id }) }
  function Result() { return h(Results, { api, id: useParams().id }) }
  const router = createMemoryRouter([{ element: h(ListNavigation, null, h(Outlet)), children: [
    { path: assignments, element: h(StudentCatalog, { api, view: 'assignments' }) },
    { path: assignments + '/:id', Component: Receipt },
    { path: assignments + '/:id/result', Component: Result },
    { path: results, element: h(Results, { api }) },
  ] }], { initialEntries: [initial] })
  const root = createRoot(document.querySelector('main'))
  t.after(async () => {
    await act(async () => root.unmount())
    router.dispose()
    sessionStorage.clear()
  })
  await act(async () => root.render(h(RouterProvider, { router })))
  return { reads, deliveries, location: () => router.state.location, back: () => act(async () => router.navigate(-1)) }
}

const detail = assignments + '/delivery-9'
const waitSearch = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 280)) })

test('receipt → result → filtered assignments preserves page, original action and read count', async t => {
  const query = '?q=Task&status=submitted&page=2'
  const { reads, location } = await mount(t, assignments + query)
  await waitSearch()
  const start = reads.length
  await follow('View receipt')
  assert.equal(location().pathname, detail)
  await follow('View result')
  assert.equal(location().pathname, detail + '/result')
  assert.equal(location().search, '')
  assert.deepEqual(reads.slice(start), ['list', 'problem', 'receipt', 'list', 'problem', 'result'])
  await follow('Back to my assignments')
  await waitSearch()
  assert.equal(location().pathname, assignments)
  assert.equal(location().search, query)
  assert.equal(document.querySelector('input[type=search]').value, 'Task')
  assert.equal(document.querySelector('select').value, 'submitted')
  assert.ok(document.activeElement === link('View receipt'))
  assert.equal(document.activeElement.getAttribute('href'), detail)
})

test('browser Back visits the receipt then restores page 2 and the exact action', async t => {
  const { back, location } = await mount(t, assignments + '?page=2')
  await follow('View receipt')
  await follow('View result')
  await back()
  assert.equal(location().pathname, detail)
  await back()
  assert.equal(location().search, '?page=2')
  assert.ok(document.activeElement === link('View receipt'))
})

test('direct View result and a detour through Open assignment preserve the originating link', async t => {
  const { location } = await mount(t, assignments + '?page=2')
  await follow('View result')
  assert.equal(link('Back to my assignments').getAttribute('href'), assignments + '?page=2')
  await follow('Open assignment')
  await follow('Back to my assignments')
  assert.equal(location().search, '?page=2')
  assert.ok(document.activeElement === link('View result'))
})

test('My results page 2 survives result → assignment → result without copying private data', async t => {
  const { location } = await mount(t, results + '?page=2')
  await follow('Task 6')
  await follow('Open assignment')
  assert.equal(link('Back to my results')?.getAttribute('href'), results + '?page=2')
  assert.equal(location().search, '')
  await follow('View result')
  assert.doesNotMatch(JSON.stringify(location().state), /synthetic-receipt|Public|Add two numbers/)
  await follow('Back to my results')
  assert.equal(location().pathname, results)
  assert.equal(location().search, '?page=2')
  assert.ok(document.activeElement === link('Task 6'))
})

test('direct URLs and invalid history fall back to local student lists', async t => {
  await mount(t, { pathname: detail + '/result', search: '?page=3&token=discard',
    state: { listPath: '//example.invalid', listSearch: '?page=9', listKey: {} } })
  assert.equal(link('Back to my results').getAttribute('href'), results + '?page=3')
  assert.doesNotMatch(link('Open assignment').href, /discard|example/)
})

test('direct receipt without history returns to My assignments', async t => {
  await mount(t, detail)
  assert.equal(link('Back to my assignments').getAttribute('href'), assignments)
})

test('only list fields travel with receipt links, even with unrelated history or URL parameters', async t => {
  const { location } = await mount(t, assignments + '?page=2&token=discard&redirect=elsewhere#ignore')
  await follow('View receipt')
  assert.equal(link('Back to my assignments').getAttribute('href'), assignments + '?page=2')
  assert.doesNotMatch(JSON.stringify(location().state), /discard|redirect|ignore/)
  await follow('View result')
  assert.equal(link('Back to my assignments').getAttribute('href'), assignments + '?page=2')
})

test('a delivery removed before the result loads still has a safe return path', async t => {
  const { deliveries } = await mount(t, assignments + '?page=2')
  await follow('View receipt')
  deliveries.splice(8)
  await follow('View result')
  assert.match(document.body.textContent, /Results unavailable/)
  assert.equal(link('Back to my assignments')?.getAttribute('href'), assignments + '?page=2')
  await follow('Back to my assignments')
  assert.equal(document.querySelectorAll('tbody tr').length, 8)
  assert.doesNotMatch(document.body.textContent, /Task 9|synthetic-receipt/)
})

for (const [listPath, listSearch, label, expected] of [
  ['/student/submit', '?q=Sum&page=2', 'Back to ready assignments', '/student/submit?q=Sum&page=2'],
  ['/student/dashboard', '?page=3', 'Back to overview', '/student/dashboard'],
  [assignments, { page: 2 }, 'Back to my assignments', assignments],
]) {
  test('receipt and result share a validated list destination for ' + listPath, async t => {
    const { location } = await mount(t, { pathname: detail, state: { listPath, listSearch, listKey: 'origin', secret: 'discard' } })
    assert.equal(link(label)?.getAttribute('href'), expected)
    await follow('View result')
    assert.equal(location().search, '')
    assert.equal(link(label)?.getAttribute('href'), expected)
    assert.doesNotMatch(JSON.stringify(location().state), /discard/)
  })
}

test('duplicate keys cannot replace an invalid first page or status on return', async t => {
  const { location } = await mount(t, assignments + '?page=0&page=2&status=invalid&status=submitted')
  assert.equal(document.querySelector('select').value, 'all')
  assert.equal(link('View receipt').getAttribute('href'), assignments + '/delivery-1')
  await follow('View receipt')
  await follow('View result')
  await follow('Back to my assignments')
  assert.equal(location().search, '')
  assert.equal(document.querySelector('select').value, 'all')
  assert.ok(document.activeElement === link('View receipt'))
})

const { ApiError } = await vite.ssrLoadModule('/src/shared/api/errors.ts')
for (const single of [true, false]) {
  for (const poll of [true, false]) {
    test('P3-04 hides revoked links and metadata, detail=' + single + ', poll=' + poll, async t => {
      const id = single ? 'delivery-9' : 'delivery-1'
      let tick, revoked = !poll, probes = 0
      const timeout = window.setTimeout.bind(window)
      t.mock.method(window, 'setTimeout', (fn, delay, ...args) => {
        if (delay !== (single ? 10000 : 30000)) return timeout(fn, delay, ...args)
        tick = fn
        return 0
      })
      await mount(t, single ? detail + '/result' : results, {
        myResult: async key => {
          if (key !== id) return { status: 'PUBLISHED', final_score: 8, ai_feedback: 'Public' }
          if (revoked) throw new ApiError('', 404, 'NOT_FOUND')
          return { status: 'SUBMITTED' }
        },
        mySubmission: async () => { probes++; throw new ApiError('', 403, 'FORBIDDEN') },
      })
      if (poll) {
        assert.ok(link(single ? 'Open assignment' : 'Task 1'))
        revoked = true
        await act(async () => tick())
      }
      assert.match(document.body.textContent, /Result unavailable/)
      assert.doesNotMatch(document.body.textContent, single ? /Task 9|Open assignment|Due / : /Task 1\b/)
      assert.ok(!document.querySelector('a[href*="' + id + '"]'))
      if (!single) assert.ok(link('Task 2'))
      assert.equal(probes, 1)
      revoked = false
      await act(async () => document.querySelector('button.button-secondary').click())
      assert.ok(link(single ? 'Open assignment' : 'Task 1'))
    })
  }
}

test('P3-04 a slow sibling cannot delay hiding a revoked assignment during polling', async t => {
  let tick, polling = false
  const slow = Promise.withResolvers()
  const timeout = window.setTimeout.bind(window)
  t.mock.method(window, 'setTimeout', (fn, delay, ...args) => {
    if (delay !== 30000) return timeout(fn, delay, ...args)
    tick = fn
    return 0
  })
  await mount(t, results, {
    myResult: async id => {
      if (!polling) return { status: 'SUBMITTED' }
      if (id === 'delivery-1') throw new ApiError('', 403, 'FORBIDDEN')
      return slow.promise
    },
  })
  assert.ok(link('Task 1'))
  polling = true
  await act(async () => tick())
  assert.ok(!link('Task 1'))
  assert.ok(link('Task 2'))
  await act(async () => slow.resolve({ status: 'FAILED' }))
  assert.ok(!link('Task 1'))
})
