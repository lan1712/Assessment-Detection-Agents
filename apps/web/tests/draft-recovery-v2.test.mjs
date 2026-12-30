import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act, createElement as h, useState } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { createServer } from 'vite'

const { window } = new JSDOM('<main></main>', { url: 'http://localhost/', pretendToBeVisual: true })
Object.assign(globalThis, { window, document: window.document, sessionStorage: window.sessionStorage,
  Element: window.Element, Node: window.Node, HTMLAnchorElement: window.HTMLAnchorElement, IS_REACT_ACT_ENVIRONMENT: true })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: window.navigator })
window.HTMLElement.prototype.scrollIntoView = () => {}
window.HTMLDialogElement.prototype.showModal = function () { this.open = true }
window.HTMLDialogElement.prototype.close = function () { this.open = false }
const { createRoot } = await import('react-dom/client')

// Keep the actual forms, router, storage, conversion and submission checks. JSDOM has no editor layout.
const vite = await createServer({
  configFile: false, envDir: false, server: { middlewareMode: true, hmr: false, watch: null },
  plugins: [{ name: 'editor-surfaces', enforce: 'pre', load(id) {
    if (/\/(SolutionEditor|StarterEditor)\.tsx$/.test(id)) return 'export default () => null'
    if (id.endsWith('/ProblemEditor.tsx')) return `
      export default function Input({ value, onChange, fallback }) {
        if (window.simulateEditorFailure) return fallback ?? null
        return <textarea aria-label="Rich text" value={value} onChange={e => onChange(e.target.value)} />
      }`
  } }],
})
after(async () => { await vite.close(); window.close() })
await Promise.all([
  '/src/features/student/submissions/SolutionEditor.tsx',
  '/src/features/lecturer/assignments/v2/StarterEditor.tsx',
  '/src/shared/components/problem-editor/ProblemEditor.tsx',
].map(path => vite.ssrLoadModule(path)))
const { default: Submission } = await vite.ssrLoadModule('/src/features/student/submissions/V2Submission.tsx')
const { solutionDrafts } = await vite.ssrLoadModule('/src/features/student/submissions/solution.ts')
const { ApiError } = await vite.ssrLoadModule('/src/shared/api/errors.ts')
const { Draft } = await vite.ssrLoadModule('/src/features/lecturer/assignments/v2/Draft.tsx')
const { tabDraft, blankDraft } = await vite.ssrLoadModule('/src/features/lecturer/assignments/v2/tabDraft.ts')
const { default: Assignments } = await vite.ssrLoadModule('/src/features/lecturer/assignments/v2/Assignments.tsx')
const { AppShell } = await vite.ssrLoadModule('/src/layouts/AppShell.tsx')
const { LanguageProvider } = await vite.ssrLoadModule('/src/i18n/LanguageProvider.tsx')
const { AuthContext } = await vite.ssrLoadModule('/src/features/auth/AuthProvider.tsx')
const one = selector => document.querySelector(selector)
const button = label => [...document.querySelectorAll('button')].find(el => el.textContent === label)
const text = () => document.body.textContent
async function click(name) {
  const el = button(name)
  assert.ok(el && !el.disabled, 'missing button ' + name)
  await act(async () => { el.focus(); el.click() })
}
async function change(el, value) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
}
async function mount(t, element, initialEntries = ['/']) {
  const router = createMemoryRouter([{ path: '*', element }], { initialEntries })
  const root = createRoot(one('main'))
  t.after(async () => {
    await act(async () => root.unmount())
    router.dispose()
    sessionStorage.clear()
  })
  await act(async () => root.render(h(RouterProvider, { router })))
  return router
}

const row = { id: 'delivery', revision_id: 'revision', class_id: 'room', status: 'OPEN',
  opens_at: '2025-01-01T00:00:00Z', deadline_at: '2099-01-01T00:00:00Z' }
const languages = ['cpp', 'python'].map(language => ({ language, template: '', editable_lines: [] }))
const problem = { title: 'Sum', statement: 'Add two numbers.', format: 'TEXT', public_tests: [], languages }
const receipt = { submission_id: 'receipt-1', accepted_at: '2026-12-24T09:15:00Z', language: 'cpp' }
async function student(t, mode) {
  const store = solutionDrafts('student', row)
  store.save(languages[0], { 0: 'first draft' })
  store.save(languages[1], { 0: 'second draft' })
  const writes = []
  let reads = 0
  const api = {
    myDeliveries: async () => [row], openAssignment: async () => problem,
    mySubmission: async () => {
      reads++
      if (reads >= (mode === 'existing' ? 2 : 3)) return receipt
      throw new ApiError('', 404, 'NO_SUBMISSION')
    },
    submit: async id => {
      writes.push(id)
      if (mode === 'lost') throw new TypeError('Response lost')
      return receipt
    },
  }
  await mount(t, h(Submission, { api, userId: 'student', id: row.id }))
  await click('Submit solution')
  await click('Confirm submission')
  return { writes, store }
}

test('an earlier receipt prevents upload and keeps every unsent draft available for copying only in memory', async t => {
  const { writes, store } = await student(t, 'existing')
  assert.deepEqual(writes, [])
  assert.match(text(), /already submitted/i)
  assert.match(text(), /was not sent/i)
  assert.doesNotMatch(text(), /Submission received/)
  assert.match(text(), /receipt-1/)
  assert.equal(button('Submit solution'), undefined)
  assert.deepEqual(store.restore(languages).edits, {})
  assert.equal(one('textarea[readonly]').value, 'second draft')
  await change(one('select'), 'cpp')
  assert.equal(one('textarea[readonly]').value, 'first draft')
  const copied = []
  window.navigator.clipboard = { writeText: async code => copied.push(code) }
  await click('Copy code')
  assert.deepEqual(copied, ['first draft'])
  assert.equal(sessionStorage.length, 0)
  assert.equal(window.dispatchEvent(new window.Event('beforeunload', { cancelable: true })), false)
})

test('clipboard denial selects the local draft and explains manual copying', async t => {
  await student(t, 'existing')
  window.navigator.clipboard = { writeText: async () => { throw new Error('Unavailable') } }
  await click('Copy code')
  const code = one('textarea[readonly]')
  assert.equal(document.activeElement, code)
  assert.equal(code.selectionEnd - code.selectionStart, code.value.length)
  assert.match(text(), /manually/i)
})

test('Check status after a lost POST shows the receipt and a copy without claiming the POST never happened', async t => {
  const { writes, store } = await student(t, 'lost')
  await click('Check status')
  assert.deepEqual(writes, [row.id])
  assert.match(text(), /receipt-1/)
  assert.doesNotMatch(text(), /was not sent/i)
  assert.equal(one('textarea[readonly]')?.value, 'second draft')
  assert.equal(button('Submit solution'), undefined)
  assert.deepEqual(store.restore(languages).edits, {})
})

test('a failed status check keeps unsaved edits copyable while access is being checked, without the old problem', async t => {
  const pending = Promise.withResolvers()
  let checks = 0
  const api = {
    myDeliveries: async () => ++checks === 3 ? pending.promise : [row],
    openAssignment: async () => problem,
    mySubmission: async () => { throw new ApiError('', 404, 'NO_SUBMISSION') },
    submit: async () => { throw new TypeError('Response lost') },
  }
  t.mock.method(window.Storage.prototype, 'setItem', () => { throw new Error('Storage blocked') })
  await mount(t, h(Submission, { api, userId: 'student', id: row.id }))
  await click('Load sample A')
  await click('Submit solution')
  await click('Confirm submission')
  const code = one('textarea[readonly]').value
  assert.ok(code)
  await click('Check status')
  const waiting = one('textarea[readonly]')?.value
  await act(async () => pending.reject(new ApiError('', 429, 'LIMIT_REACHED', 60000)))
  assert.equal(waiting, code)
  assert.equal(one('textarea[readonly]')?.value, code)
  assert.equal(window.dispatchEvent(new window.Event('beforeunload', { cancelable: true })), false)
  assert.doesNotMatch(text(), /Add two numbers/)
  assert.match(text(), /editable parts/i)
  assert.equal(button('Submit solution'), undefined)
})

test('opening a receipt recovers a matching local draft once and leaves other scopes untouched', async t => {
  const store = solutionDrafts('student', row)
  store.save(languages[1], { 0: 'my draft' })
  const other = solutionDrafts('student', { ...row, revision_id: 'old' })
  other.save(languages[0], { 0: 'old draft' })
  const api = { myDeliveries: async () => [row], openAssignment: async () => problem, mySubmission: async () => receipt }
  await mount(t, h(Submission, { api, userId: 'student', id: row.id }))
  assert.equal(one('textarea[readonly]')?.value, 'my draft')
  assert.equal(one('select'), null)
  assert.deepEqual(store.restore(languages).edits, {})
  assert.equal(other.restore(languages).edits.cpp[0], 'old draft')
})

test('a confirmed POST shows the normal receipt and removes local drafts', async t => {
  const { store, writes } = await student(t, 'accepted')
  assert.deepEqual(writes, [row.id])
  assert.match(text(), /Submission received/)
  assert.equal(one('textarea[readonly]'), null)
  assert.deepEqual(store.restore(languages).edits, {})
})

test('conversion keeps the rich draft at 20,001 characters, reports inline and accepts exactly 20,000 after editing', async t => {
  const store = tabDraft('lecturer')
  const limit = 'a'.repeat(20000)
  const richHtml = '<p>' + limit + 'b</p>'
  assert.ok(store.save({ ...blankDraft(), statement: 'Original', richHtml }))
  const alerts = t.mock.method(window, 'alert', () => {})
  const confirm = t.mock.method(window, 'confirm', () => true)
  await mount(t, h(Draft, { userId: 'lecturer', api: {} }))
  const convert = 'Convert to plain text'
  await click(convert)
  assert.equal(alerts.mock.callCount(), 0)
  assert.equal(confirm.mock.callCount(), 0)
  assert.equal(document.activeElement, button(convert))
  const error = document.getElementById(button(convert).getAttribute('aria-describedby'))
  assert.equal(error?.getAttribute('role'), 'alert')
  assert.match(error.textContent, /20,000/)
  assert.equal(store.read().statement, 'Original')
  assert.equal(store.read().richHtml, richHtml)
  await change(one('input[maxlength="160"]'), 'Title edit')
  assert.equal(error.isConnected, true)
  await change(one('[aria-label="Rich text"]'), '<p>' + limit + '</p>')
  assert.equal(error.isConnected, false)
  assert.equal(button(convert).hasAttribute('aria-describedby'), false)
  await click(convert)
  assert.equal(confirm.mock.callCount(), 0)
  await decide('Convert text')
  assert.equal(store.read().statement, limit)
  assert.equal(store.read().richHtml, undefined)
})

for (const scenario of ['receipt', 'post', 'other tab', 'deadline']) {
  test('429 on submission preserves edits, waits and rechecks on manual retry: ' + scenario, async t => {
    const store = solutionDrafts('student', row)
    store.save(languages[0], { 0: 'synthetic draft' })
    let checks = 0, reads = 0, writes = 0
    const limited = new ApiError('', 429, 'LIMIT', 60_000)
    let now = Date.now()
    t.mock.method(Date, 'now', () => now)
    const api = {
      myDeliveries: async () => ++checks === 3 && scenario === 'deadline' ? [{ ...row, status: 'CLOSED' }] : [row],
      openAssignment: async () => problem,
      mySubmission: async () => {
        reads++
        if (reads === 2 && scenario !== 'post') throw limited
        if (reads === 3 && scenario === 'other tab') return receipt
        throw new ApiError('', 404, 'NO_SUBMISSION')
      },
      submit: async () => {
        if (++writes === 1 && scenario === 'post') throw limited
        return receipt
      },
    }
    await mount(t, h(Submission, { api, userId: 'student', id: row.id }))
    await click('Submit solution')
    await click('Confirm submission')
    assert.match(text(), /60 seconds/)
    assert.doesNotMatch(text(), /Check your input/)
    assert.ok(button('Submit solution').disabled)
    assert.equal(store.restore(languages).edits.cpp[0], 'synthetic draft')
    await act(async () => { button('Submit solution').click(); now += 60_001
      await new Promise(resolve => setTimeout(resolve, 1050)) })
    assert.equal(checks, 2)
    assert.equal(writes, scenario === 'post' ? 1 : 0)
    await click('Submit solution')
    await click('Confirm submission')
    assert.equal(checks, 3)
    assert.equal(writes, scenario === 'post' ? 2 : scenario === 'receipt' ? 1 : 0)
    assert.match(text(), scenario === 'deadline' ? /Submissions closed/ :
      scenario === 'other tab' ? /Already submitted/ : /Submission received/)
  })
}

test('opening after rate limiting waits for explicit refresh and handles a second 429', async t => {
  let reads = 0
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const api = { myDeliveries: async () => [row], openAssignment: async () => problem,
    mySubmission: async () => { reads++; throw new ApiError('', 429, 'LIMIT', reads * 2000) } }
  await mount(t, h(Submission, { api, userId: 'student', id: row.id }))
  assert.match(text(), /2 seconds/)
  assert.ok(!button('Refresh'))
  // Clock granularity can leave the displayed second unchanged at the first tick.
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 1050)) })
  await act(async () => { now += 2000; await new Promise(resolve => setTimeout(resolve, 1050)) })
  assert.equal(reads, 1)
  await click('Refresh')
  assert.match(text(), /4 seconds/)
  assert.ok(!button('Refresh'))
})

const confirmDialog = () => one('dialog.confirmation[open]')
const canUnload = () => window.dispatchEvent(new window.Event('beforeunload', { cancelable: true }))

async function decide(label, twice = false) {
  const dialog = confirmDialog()
  assert.ok(dialog, 'expected an in-page confirmation')
  assert.ok(document.getElementById(dialog.getAttribute('aria-labelledby'))?.textContent)
  assert.ok(document.getElementById(dialog.getAttribute('aria-describedby'))?.textContent)
  const target = [...dialog.querySelectorAll('button')].find(node => node.textContent === label)
  assert.ok(target && !target.disabled, 'missing action ' + label)
  await act(async () => { target.click(); if (twice) target.click() })
}

async function escapeConfirmation() {
  const dialog = confirmDialog()
  assert.ok(dialog, 'missing confirmation')
  assert.equal(document.activeElement.textContent, 'Cancel')
  await act(async () => dialog.dispatchEvent(new window.Event('cancel', { cancelable: true })))
  assert.ok(!confirmDialog())
}

test('S7-12 draft replacement and discard wait for a decision, Esc returns focus', async t => {
  const native = t.mock.method(window, 'confirm', () => false)
  const store = tabDraft('lecturer')
  store.save({ ...blankDraft(), title: 'Keep', statement: 'Current problem' })
  await mount(t, h(Draft, { userId: 'lecturer', api: {} }))
  await click('Use sum sample')
  assert.equal(store.read().statement, 'Current problem')
  await escapeConfirmation()
  assert.ok(document.activeElement === button('Use sum sample'))
  await click('Use sum sample')
  await decide('Replace statement')
  assert.notEqual(store.read().statement, 'Current problem')
  assert.equal(store.read().title, 'Keep')
  await click('Discard draft')
  await decide('Cancel')
  assert.equal(store.read().title, 'Keep')
  await click('Discard draft')
  await decide('Discard draft', true)
  assert.ok(!store.read())
  assert.equal(one('input[maxlength="160"]').value, '')
  assert.equal(native.mock.callCount(), 0)
  assert.ok(canUnload())
})

test('S7-12 restoring original text preserves rich edits until confirmed', async t => {
  const store = tabDraft('lecturer')
  store.save({ ...blankDraft(), statement: 'Original', richHtml: '<p>Formatted</p>' })
  await mount(t, h(Draft, { userId: 'lecturer', api: {} }))
  await click('Restore original text')
  await escapeConfirmation()
  assert.equal(store.read().richHtml, '<p>Formatted</p>')
  await click('Restore original text')
  await decide('Restore text')
  assert.equal(store.read().richHtml, undefined)
  assert.equal(store.read().statement, 'Original')
})

test('S7-12 rubric template only replaces custom criteria after confirmation', async t => {
  const store = tabDraft('lecturer')
  store.save({ ...blankDraft(), rubricStep: true, rubric: [{ key: 'custom', description: 'Keep', points: '10' }] })
  await mount(t, h(Draft, { userId: 'lecturer', api: {} }))
  await change(one('#rubric-template'), 'correctness-and-quality')
  await escapeConfirmation()
  assert.equal(one('#rubric-template').value, '')
  assert.equal(store.read().rubric[0].key, 'custom')
  await change(one('#rubric-template'), 'correctness-and-quality')
  await decide('Replace criteria')
  assert.equal(store.read().rubric.length, 2)
})

test('S7-12 dirty draft blocks Back and navigates only after Leave, preserving recovery', async t => {
  const store = tabDraft('lecturer')
  store.save({ ...blankDraft(), title: 'Keep me' })
  const router = await mount(t, h(Draft, { userId: 'lecturer', api: {} }), ['/previous', '/edit'])
  assert.equal(canUnload(), false)
  await act(async () => router.navigate(-1))
  assert.equal(router.state.location.pathname, '/edit')
  await escapeConfirmation()
  assert.equal(router.state.location.pathname, '/edit')
  await act(async () => router.navigate('/other?tab=1'))
  await decide('Leave page', true)
  assert.equal(router.state.location.pathname, '/other')
  assert.equal(router.state.location.search, '?tab=1')
  assert.equal(store.read().title, 'Keep me')
})

test('S7-12 a save in progress cannot be bypassed or replay an earlier blocked navigation', async t => {
  const pending = Promise.withResolvers()
  const store = tabDraft('lecturer')
  store.save({ ...blankDraft(), rubricStep: true, title: 'Sample', statement: 'Add two numbers.' })
  const router = await mount(t, h(Draft, { userId: 'lecturer', api: { createRevision: () => pending.promise } }))
  await click('Save & continue')
  assert.ok(confirmDialog())
  await decide('Save revision', true)
  assert.ok(button('Saving…'))
  await act(async () => router.navigate('/unwanted'))
  assert.equal(router.state.location.pathname, '/')
  assert.ok(!confirmDialog())
  await act(async () => pending.resolve({ revision_id: 'saved' }))
  assert.equal(router.state.location.pathname, '/lecturer/assignments')
  assert.ok(!confirmDialog())
})

test('S7-12 recovered IDE edits survive canceled navigation and guard a tab reload', async t => {
  const store = solutionDrafts('student', row)
  store.save(languages[0], { 0: 'Recovered' })
  const api = { myDeliveries: async () => [row], openAssignment: async () => problem, mySubmission: async () => receipt }
  const router = await mount(t, h(Submission, { api, userId: 'student', id: row.id }))
  await act(async () => router.navigate('/student/assignments'))
  assert.match(confirmDialog()?.textContent ?? '', /Copy your code/)
  await decide('Cancel')
  assert.equal(one('textarea[readonly]').value, 'Recovered')
  assert.equal(canUnload(), false)
  await act(async () => router.navigate('/student/results'))
  await decide('Leave page')
  assert.equal(router.state.location.pathname, '/student/results')
})

async function shell(t, signOut, child = null, profile = {}) {
  window.scrollTo = () => {}
  window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} })
  const value = { user: { id: 'lecturer', role: 'lecturer', displayName: 'Teacher', username: 'demo', ...profile }, signOut, mode: 'api', workspace: 'v2' }
  return mount(t, h(LanguageProvider, null, h(AuthContext.Provider, { value }, h(AppShell, null, child))))
}

async function openProfile(trigger = '.topbar .pf-trigger') {
  const button = one(trigger)
  assert.ok(button)
  await act(async () => { button.focus(); button.click() })
  const dialog = one('dialog#profile[open]')
  assert.ok(dialog)
  return dialog
}

test('revision refresh keeps keyboard focus and ignores extra clicks until the request settles', async t => {
  let reads = 0
  let respond
  const api = {
    listRevisions: () => ++reads === 1 ? Promise.resolve([]) : new Promise((resolve, reject) => { respond = { resolve, reject } }),
    onRevisionsChange: () => () => {},
  }
  const router = await shell(t, assert.fail, h(Assignments, { userId: 'lecturer', api, create: false }))
  await act(async () => router.navigate('/lecturer/assignments'))
  const refresh = one('button[aria-label="Refresh assignments"]')
  await act(async () => { refresh.focus(); refresh.click() })
  assert.ok(refresh === document.activeElement, 'refresh stays focused while loading')
  await act(async () => refresh.click())
  assert.equal(reads, 2)
  await act(async () => respond.reject(new Error('synthetic offline')))
  assert.ok(refresh === document.activeElement)
  assert.ok(one('.feedback-error'))
  await act(async () => refresh.click())
  const input = one('input[type="search"]')
  input.focus()
  await act(async () => respond.resolve([]))
  assert.ok(input === document.activeElement)
  assert.equal(reads, 3)
})

test('v2 has one profile trigger in the header and a keyboard-labelled sidebar that preserves content', async t => {
  const router = await shell(t, assert.fail, h('input', { id: 'filter' }))
  const links = () => [...document.querySelectorAll('.sidebar .nav-link')]
  assert.equal(document.querySelectorAll('.pf-trigger,.pf-person').length, 1)
  assert.ok(one('.topbar .pf-trigger'))
  assert.equal(links().length, 8)
  assert.ok(links().some(link => link.textContent === 'Similarity & Viva'))
  const toggle = one('.sidebar button[aria-expanded]')
  assert.equal(toggle.getAttribute('aria-expanded'), 'true')
  const field = one('#filter')
  field.value = 'saved'
  await act(async () => toggle.click())
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
  assert.ok(links().every(link => link.getAttribute('aria-label')))
  const aside = one('.sidebar')
  await act(async () => {
    links()[1].focus()
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  assert.ok(aside.hasAttribute('data-hide-hint'))
  await act(async () => links()[2].focus())
  assert.ok(!aside.hasAttribute('data-hide-hint'))
  await act(async () => router.navigate('/lecturer/assignments/new'))
  assert.deepEqual(links().filter(link => link.hasAttribute('aria-current')).map(link => link.textContent), ['Create assignment'])
  await act(async () => toggle.click())
  assert.equal(toggle.getAttribute('aria-expanded'), 'true')
  assert.equal(one('#filter').value, 'saved')
})

test('student navigation highlights the assignment and result in their respective views', async t => {
  const router = await shell(t, assert.fail, null, { role: 'student' })
  const active = () => [...document.querySelectorAll('.sidebar [aria-current="page"]')].map(a => a.textContent)
  const url = '/student/assignments/00000000-0000-4000-8000-000000000123'
  await act(async () => router.navigate(url))
  assert.deepEqual(active(), ['My assignments'])
  await act(async () => router.navigate(url + '/result'))
  assert.deepEqual(active(), ['My results'])
  await act(async () => router.navigate('/student/assignments/abc/result'))
  assert.deepEqual(active(), [])
  await act(async () => router.navigate('/student/assignments/abc'))
  assert.deepEqual(active(), [])
})

test('lecturer library filters every revision, pages locally and restores the exact link after review', async t => {
  const rows = Array.from({ length: 100 }, (_, i) => ({
    assessment_id: 'a' + i, revision_id: 'rev' + String(i + 1).padStart(6, '0'), version: i % 3 + 1,
    approved: i % 2 === 0, title: i === 97 ? 'Đồ thị' : 'Same title',
  }))
  let reads = 0
  const api = {
    listRevisions: async () => { reads++; return rows.slice() },
    onRevisionsChange: () => () => {},
    getRevision: async () => { throw new Error('synthetic offline') },
  }
  const router = await shell(t, assert.fail, h(Assignments, { userId: 'lecturer', api, create: false }))
  await act(async () => router.navigate('/lecturer/assignments'))
  const links = () => [...document.querySelectorAll('tbody a')]
  const input = () => one('input[type="search"]')
  const query = value => change(input(), value)
  await act(async () => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: '/', bubbles: true })))
  assert.ok(document.activeElement === input())
  await query('temporary')
  await act(async () => input().dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  assert.equal(input().value, '')
  assert.equal(document.querySelectorAll('tbody tr').length, 10)
  assert.equal(new Set(links().map(link => link.getAttribute('aria-label'))).size, 20)
  await click('10')
  assert.match(text(), /91–100 of 100/)
  const target = links()[15]
  await act(async () => { target.focus(); target.click() })
  assert.equal(router.state.location.search, '?revision=rev000098&view=details')
  assert.ok(document.activeElement === one('#main-content'), 'focus the revision on entry')
  await act(async () => router.navigate(-1))
  assert.ok(document.activeElement === links()[15])
  await act(async () => links()[14].click())
  assert.equal(router.state.location.search, '?revision=rev000098')
  await act(async () => one('.page-header-action a').click())
  assert.ok(document.activeElement === links()[14])
  await query('098')
  assert.equal(links().length, 2)
  await query('do thi')
  assert.equal(links()[0].textContent, 'Đồ thị')
  await act(async () => one('button[aria-pressed="false"]').click())
  assert.equal(links().length, 0)
  await click('Clear filters')
  assert.equal(input().value, '')
  assert.equal(links().length, 20)
  await query('zzzz')
  assert.equal(links().length, 0)
  await query('')
  await change(one('.topbar .language-picker select'), 'vi')
  t.after(() => window.localStorage.clear())
  assert.match(text(), /1–10 trên 100 phiên bản/)
  assert.equal(reads, 1)
  await click('10')
  await act(async () => one('button[aria-label="Làm mới bài tập"]').click())
  assert.match(text(), /91–100 trên 100/)
  rows.splice(9)
  await act(async () => one('button[aria-label="Làm mới bài tập"]').click())
  assert.equal(links().length, 18)
  assert.equal(reads, 3)
})

test('profile preserves the current page and draft, and shows the student fields only for students', async t => {
  const router = await shell(t, assert.fail, h('input', { id: 'unsaved' }), {
    id: 'student', role: 'student', displayName: 'Synthetic Student', studentCode: 'DEMO024', email: 'demo@example.com',
  })
  one('#unsaved').value = 'unsaved'
  const profile = await openProfile()
  assert.match(profile.textContent, /Student profile/)
  assert.match(profile.textContent, /Student ID.*DEMO024/)
  assert.match(profile.textContent, /Email.*demo@example.com/)
  assert.ok(button('Edit').disabled)
  await click('Change password')
  assert.match(profile.textContent, /Changing your password is not available yet/)
  assert.equal(one('input[type=password]'), null)
  await act(async () => profile.dispatchEvent(new window.Event('cancel', { cancelable: true })))
  assert.equal(one('dialog#profile[open]'), null)
  assert.ok(document.activeElement === one('.topbar .pf-trigger'))
  assert.equal(router.state.location.pathname, '/')
  assert.equal(one('#unsaved').value, 'unsaved')
})

test('lecturer profile has a role, no student ID and no invented email', async t => {
  await shell(t, assert.fail, null, { studentCode: 'hidden' })
  const profile = await openProfile()
  assert.match(profile.textContent, /Lecturer profile/)
  assert.match(profile.textContent, /RoleLecturer/)
  assert.doesNotMatch(profile.textContent, /Student ID|hidden/)
  assert.match(profile.textContent, /EmailNot provided/)
})

test('profile updates both language pickers and saves only preferences, without account requests', async t => {
  const storage = window.localStorage
  storage.setItem('codentity:time-zone', 'Unknown/Invalid')
  t.after(() => storage.clear())
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected request') })
  await shell(t, assert.fail, null, { role: 'student', email: 'synthetic@example.com' })
  const profile = await openProfile()
  assert.match(one('#pfZoneValue').textContent, /Automatic/)
  assert.equal(document.querySelectorAll('.pf-copy').length, 0)
  await change(one('#pfLang'), 'vi')
  assert.match(profile.textContent, /Hồ sơ sinh viên/)
  assert.match(profile.textContent, /Mã sinh viênChưa cung cấp/)
  assert.equal(one('.topbar .language-picker select').value, 'vi')
  await act(async () => one('#pfZone').click())
  assert.equal(document.querySelectorAll('#pfZoneList button[tabindex="0"]').length, 1)
  await change(one('#pfFind'), 'nhat ban')
  await act(async () => {
    const japan = one('#pfZoneList button')
    japan.focus()
    japan.click()
  })
  assert.equal(document.activeElement.id, 'pfZone')
  assert.match(one('#pfZoneValue').textContent, /Nhật Bản/)
  assert.equal(storage.getItem('codentity:language'), 'vi')
  assert.equal(storage.getItem('codentity:time-zone'), 'Asia/Tokyo')
  assert.doesNotMatch(JSON.stringify(storage), /synthetic@example/)
  assert.equal(fetch.mock.callCount(), 0)
})

test('profile stays usable when the browser blocks preference storage', async t => {
  t.mock.method(window.Storage.prototype, 'setItem', () => { throw new Error('Blocked') })
  await shell(t, assert.fail)
  const profile = await openProfile()
  await change(one('#pfLang'), 'vi')
  assert.match(profile.textContent, /Không thể lưu cài đặt/)
  await act(async () => one('#pfZone').click())
  await change(one('#pfFind'), 'ho chi minh')
  await act(async () => one('#pfZoneList button').click())
  assert.match(one('#pfZoneValue').textContent, /Việt Nam/)
  assert.match(profile.textContent, /Không thể lưu cài đặt/)
})

test('S7-12 logout protects stored drafts and ignores a second click, failure leaves the session open', async t => {
  const store = tabDraft('lecturer')
  store.save({ ...blankDraft(), title: 'Synthetic' })
  let calls = 0
  const router = await shell(t, async () => ++calls > 1)
  await openProfile()
  await click('Log out')
  await escapeConfirmation()
  assert.ok(document.activeElement === button('Log out'))
  assert.equal(calls, 0)
  await click('Log out')
  await decide('Log out', true)
  assert.equal(calls, 1)
  assert.equal(router.state.location.pathname, '/')
  assert.equal(store.read().title, 'Synthetic')
  await click('Log out')
  await decide('Log out')
  assert.equal(calls, 2)
  assert.equal(router.state.location.pathname, '/login')
})

test('S7-12 logout without a draft goes straight to sign out', async t => {
  let calls = 0
  const router = await shell(t, async () => { calls++; return true })
  await openProfile()
  await click('Log out')
  assert.equal(calls, 1)
  assert.equal(router.state.location.pathname, '/login')
  assert.ok(!confirmDialog())
})

async function setupTests(t, overrides = {}, state = 'DONE') {
  const revision = { revision_id: 'rev', assessment_id: 'a', approved: false, version: 1, title: 'Sum',
    statement: '<b>Synthetic only</b>', format: 'TEXT', languages, rubric: [] }
  const saved = { id: 'case', input: '2 3', expected_output: '5', visibility: 'PUBLIC', version: 1,
    verified: false, origin: 'GEMINI', ...overrides }
  const writes = []
  let reload, update
  const api = {
    listRevisions: async () => [revision], getRevision: async () => revision, onRevisionsChange: () => () => {},
    onTestsChange: (_id, handler, apply) => { reload = handler; update = apply; return () => {} },
    listTests: async () => ({ state, tests: [{ ...saved }] }),
    verifyTest: async (rev, id, data) => {
      writes.push(['verify', rev, id, data.version])
      const test = { ...saved, verified: true, version: 2 }
      Object.assign(saved, test)
      update(test)
      return { test }
    },
    createManualTest: async (id, data) => {
      writes.push(['manual', id, data])
      return { id: 'custom', verified: false }
    },
    dropTest: async (...args) => writes.push(['delete', ...args]),
    approveTests: async (id, data) => writes.push(['approve', id, data.test_ids]),
    generateTests: async (id, data, _key, statement) => writes.push(['generate', id, data.count, statement]),
  }
  await mount(t, h(Assignments, { userId: 'lecturer', api, create: false }), ['/lecturer/assignments?revision=rev'])
  return { api, writes, saved, refresh: () => act(async () => reload()) }
}

test('S7-12 verification is separate from editing, approval only writes once', async t => {
  const { writes } = await setupTests(t)
  await click('Edit / Verify')
  await click('Verify')
  await escapeConfirmation()
  assert.ok(one('dialog.test-editor[open]'))
  assert.ok(document.activeElement === button('Verify'))
  assert.equal(writes.length, 0)
  await click('Verify')
  await decide('Verify test', true)
  await click('Select all verified tests')
  await click('Next: Review')
  await click('Approve selected (1)')
  await decide('Cancel')
  assert.deepEqual(writes, [['verify', 'rev', 'case', 1]])
  await click('Approve selected (1)')
  await decide('Approve tests', true)
  assert.deepEqual(writes, [['verify', 'rev', 'case', 1], ['approve', 'rev', ['case']]])
})

test('S7-12 refreshing the test set invalidates a pending delete', async t => {
  const { writes, saved, refresh } = await setupTests(t)
  await click('Edit / Verify')
  await click('Delete')
  assert.ok(confirmDialog())
  saved.version++
  await refresh()
  assert.ok(!confirmDialog())
  assert.equal(writes.length, 0)
  await click('Edit / Verify')
  await click('Delete')
  await escapeConfirmation()
  assert.equal(writes.length, 0)
  await click('Delete')
  await decide('Delete test', true)
  assert.deepEqual(writes, [['delete', 'rev', 'case']])
})

test('S7-12 synthetic review shows the exact saved text safely, no provider call on cancel', async t => {
  const { writes } = await setupTests(t)
  await click('Generate tests')
  await click('Generate with Gemini')
  assert.ok(confirmDialog())
  assert.match(confirmDialog().textContent, /<b>Synthetic only<\/b>/)
  assert.ok(!confirmDialog().querySelector('b'))
  await decide('Cancel')
  assert.equal(writes.length, 0)
  await click('Generate tests')
  await click('Generate with Gemini')
  await decide('Send to Gemini', true)
  assert.deepEqual(writes, [['generate', 'rev', 4, '<b>Synthetic only</b>']])
})

test('S7-12 browser navigation dismisses a logout request from a previous page', async t => {
  tabDraft('lecturer').save({ ...blankDraft(), title: 'Saved' })
  let calls = 0
  const router = await shell(t, async () => { calls++; return true })
  await act(async () => router.navigate('/lecturer/classes'))
  await openProfile()
  await click('Log out')
  assert.ok(confirmDialog())
  await act(async () => router.navigate(-1))
  assert.equal(router.state.location.pathname, '/')
  assert.ok(!confirmDialog())
  assert.equal(calls, 0)
})

test('S7-12 only one leave decision survives Back while logout is open in the draft editor', async t => {
  tabDraft('lecturer').save({ ...blankDraft(), title: 'Keep' })
  const router = await shell(t, async () => assert.fail('unexpected logout'), h(Draft, { api: {}, userId: 'lecturer' }))
  await openProfile()
  await click('Log out')
  assert.ok(confirmDialog())
  await act(async () => router.navigate('/lecturer/classes'))
  assert.equal(document.querySelectorAll('dialog.confirmation[open]').length, 1)
  await escapeConfirmation()
  assert.equal(router.state.location.pathname, '/')
  assert.equal(one('input[maxlength="160"]').value, 'Keep')
})

for (const outcome of ['success', 'uncertain']) {
  test('S7-12 pending submission keeps navigation and logout locked until ' + outcome, async t => {
    const checking = Promise.withResolvers()
    const writing = Promise.withResolvers()
    let checks = 0, writes = 0
    const api = {
      myDeliveries: async () => ++checks === 1 ? [row] : checking.promise, openAssignment: async () => problem,
      mySubmission: async () => { throw new ApiError('', 404, 'NO_SUBMISSION') },
      submit: () => { writes++; return writing.promise },
    }
    const router = await shell(t, async () => assert.fail('unexpected logout'), h(Submission, { api, userId: 'student', id: row.id }))
    await click('Load sample A')
    await click('Submit solution')
    await click('Confirm submission')
    await openProfile()
    assert.ok(button('Log out').disabled)
    assert.equal(text().includes('Not submitted.'), false)
    assert.equal(canUnload(), false)
    await act(async () => router.navigate('/other'))
    assert.ok(!confirmDialog())
    assert.equal(router.state.location.pathname, '/')
    await act(async () => checking.resolve([row]))
    assert.equal(writes, 1)
    assert.equal(text().includes('Not submitted.'), false)
    await act(async () => router.navigate('/other'))
    assert.ok(!confirmDialog())
    assert.ok(button('Log out').disabled)
    assert.equal(router.state.location.pathname, '/')
    await act(async () => {
      if (outcome === 'success') writing.resolve(receipt)
      else writing.reject(new TypeError('Lost response'))
    })
    assert.equal(button('Log out').disabled, false)
    assert.equal(writes, 1)
    assert.equal(router.state.location.pathname, '/')
    await act(async () => router.navigate('/student/results'))
    if (outcome === 'uncertain') {
      assert.match(confirmDialog()?.textContent ?? '', /status is unknown/i)
      await decide('Cancel')
      assert.ok(one('textarea[readonly]').value)
    } else {
      assert.ok(!confirmDialog())
      assert.equal(router.state.location.pathname, '/student/results')
    }
  })
}

const restricted = {
  ...problem, title: 'Restricted title', statement: 'Restricted statement',
  public_tests: [{ input: 'Private marker input', expected_output: 'Private marker output' }],
  languages: [{ language: 'cpp', template: 'Locked header\nEditable hint\nReplace me\nLocked tail\nPreset code',
    editable_lines: [{ from_line: 2, to_line: 3 }, { from_line: 5, to_line: 5 }] }, languages[1]],
}

async function confirmAccess(t, scenario, draft = true) {
  const store = solutionDrafts('student', row)
  const other = solutionDrafts('student', { ...row, id: 'another' })
  other.save(languages[1], { 0: 'keep other work' })
  if (draft) {
    store.save(languages[1], { 0: 'my Python draft' })
    store.save(restricted.languages[0], { 1: 'Editable hint\nmy C++ draft', 3: 'Preset code' })
  }
  const calls = []
  let lists = 0, reads = 0
  const api = {
    myDeliveries: async () => {
      calls.push('list')
      if (++lists === 2) {
        if (scenario === 'removed') return []
        if (scenario === 'changed') return [{ ...row, revision_id: 'new' }]
        if (scenario === 'scheduled') return [{ ...row, status: 'SCHEDULED' }]
        if (scenario === 'list denied') throw new ApiError('', 403, 'FORBIDDEN')
      }
      return [row]
    },
    openAssignment: async () => { calls.push('problem'); return restricted },
    mySubmission: async () => {
      calls.push('receipt')
      if (++reads === 2) {
        if (scenario === 'denied') throw new ApiError('', 403, 'FORBIDDEN')
        if (scenario === 'not found') throw new ApiError('', 404, 'NOT_FOUND')
        if (scenario === 'expired') throw new ApiError('', 401, 'UNAUTHENTICATED')
        if (scenario === 'unavailable') throw new ApiError('', 503, 'SERVICE_UNAVAILABLE')
      }
      if (reads === 3 && scenario === 'lost then denied') throw new ApiError('', 404, 'NOT_FOUND')
      if (reads === 3 && scenario === 'lost then expired') throw new ApiError('', 401, 'UNAUTHENTICATED')
      throw new ApiError('', 404, 'NO_SUBMISSION')
    },
    submit: async () => {
      calls.push('POST')
      if (scenario === 'post denied') throw new ApiError('', 403, 'FORBIDDEN')
      if (scenario.startsWith('lost')) throw new TypeError('Response lost')
      return receipt
    },
  }
  await mount(t, h(Submission, { api, userId: 'student', id: row.id }))
  assert.match(text(), /Restricted title/)
  assert.match(text(), /Private marker input/)
  await click('Submit solution')
  await click('Confirm submission')
  return { calls, store, other }
}

function assertRestrictedContentGone() {
  assert.doesNotMatch(text(), /Restricted title|Restricted statement|Private marker|Locked header|Locked tail|Editable hint|Preset code|Replace me/)
  assert.equal(button('Submit solution'), undefined)
  assert.equal(button('Run code'), undefined)
  assert.equal(one('dialog[open]'), null)
}

for (const scenario of ['removed', 'list denied', 'changed', 'scheduled', 'denied', 'not found', 'expired', 'post denied']) {
  test('P3-02 restricts the IDE and scopes draft recovery: ' + scenario, async t => {
    const { calls, store, other } = await confirmAccess(t, scenario)
    const expected = ['list', 'problem', 'receipt', 'list']
    if (['denied', 'not found', 'expired', 'post denied'].includes(scenario)) expected.push('receipt')
    if (scenario === 'post denied') expected.push('POST')
    assert.deepEqual(calls, expected)
    assertRestrictedContentGone()
    assert.match(text(), /Assignment unavailable/)
    assert.doesNotMatch(text(), /Submission not confirmed/)
    assert.deepEqual(store.restore(restricted.languages).edits, {})
    assert.equal(other.restore(languages).edits.python[0], 'keep other work')
    if (scenario === 'expired') {
      assert.match(text(), /session has expired/i)
      assert.equal(one('textarea'), null)
      assert.equal(button('Copy code'), undefined)
      return
    }
    if (scenario !== 'post denied') assert.match(text(), /was not sent/i)
    assert.equal(one('textarea[readonly]')?.value, 'my C++ draft')
    const copied = []
    window.navigator.clipboard = { writeText: async value => copied.push(value) }
    await click('Copy code')
    await change(one('select'), 'python')
    await click('Copy code')
    assert.deepEqual(copied, ['my C++ draft', 'my Python draft'])
    assert.equal(window.dispatchEvent(new window.Event('beforeunload', { cancelable: true })), false)
  })
}

test('P3-02 does not expose untouched starter code as a draft', async t => {
  const { calls } = await confirmAccess(t, 'denied', false)
  assertRestrictedContentGone()
  assert.equal(calls.includes('POST'), false)
  assert.equal(one('textarea'), null)
  assert.equal(button('Copy code'), undefined)
})

for (const scenario of ['lost then denied', 'lost then expired']) {
  test('P3-02 lost POST stays uncertain until checked and is never replayed: ' + scenario, async t => {
    const { calls, store } = await confirmAccess(t, scenario)
    assert.match(text(), /Submission not confirmed/)
    await click('Check status')
    assertRestrictedContentGone()
    assert.doesNotMatch(text(), /was not sent|Submission received/)
    assert.equal(calls.filter(item => item === 'POST').length, 1)
    assert.equal(one('textarea[readonly]')?.value, scenario.endsWith('expired') ? undefined : 'my C++ draft')
    assert.deepEqual(store.restore(restricted.languages).edits, {})
  })
}

test('P3-02 a temporary error before upload does not claim an unknown POST', async t => {
  const { calls, store } = await confirmAccess(t, 'unavailable')
  assert.equal(calls.includes('POST'), false)
  assert.doesNotMatch(text(), /Submission not confirmed/)
  assert.match(text(), /was not sent/i)
  assert.equal(store.restore(restricted.languages).edits.python[0], 'my Python draft')
  await click('Submit solution')
  await click('Confirm submission')
  assert.match(text(), /Submission received/)
  assert.equal(calls.filter(item => item === 'POST').length, 1)
})

test('P3-02 restoring access to the same assignment restores tab drafts and does not submit', async t => {
  const { calls, store } = await confirmAccess(t, 'denied')
  await click('Refresh')
  assert.match(text(), /Restricted statement/)
  const restored = store.restore(restricted.languages)
  assert.equal(restored.edits.cpp?.[1], 'Editable hint\nmy C++ draft')
  assert.equal(restored.edits.python?.[0], 'my Python draft')
  assert.equal(restored.index, 0)
  assert.equal(calls.includes('POST'), false)
})

test('P3-02 opening a revoked delivery removes its stored starter without clearing other work', async t => {
  const store = solutionDrafts('student', row)
  store.save(restricted.languages[0], { 1: 'Editable hint\nmy C++ draft' })
  const other = solutionDrafts('another student', row)
  other.save(languages[0], { 0: 'keep this' })
  const api = { myDeliveries: async () => [] }
  await mount(t, h(Submission, { api, userId: 'student', id: row.id }))
  assert.match(text(), /Assignment unavailable/)
  assertRestrictedContentGone()
  assert.equal(one('textarea'), null)
  assert.deepEqual(store.restore(restricted.languages).edits, {})
  assert.equal(other.restore(languages).edits.cpp[0], 'keep this')
})

for (const scenario of ['delivery denied', 'run missing', 'run scope']) {
  test('P3-02 distinguishes delivery access from a run-specific error: ' + scenario, async t => {
    const calls = []
    solutionDrafts('student', row).save(restricted.languages[0], { 1: 'Editable hint\nmy C++ draft' })
    const api = {
      myDeliveries: async () => [row], openAssignment: async () => restricted,
      mySubmission: async () => { throw new ApiError('', 404, 'NO_SUBMISSION') },
      tryCode: async () => {
        calls.push('mock run')
        if (scenario === 'delivery denied') throw new ApiError('', 403, 'FORBIDDEN')
        if (scenario === 'run scope') throw new ApiError('', 403, 'RUN_TEST_SCOPE_DENIED')
        return { run_id: 'synthetic' }
      },
      runStatus: async () => { throw new ApiError('', 404, 'NOT_FOUND') },
    }
    await mount(t, h(Submission, { api, userId: 'student', id: row.id }))
    await click('Run public tests')
    assert.deepEqual(calls, ['mock run'])
    if (scenario === 'delivery denied') {
      assertRestrictedContentGone()
      assert.equal(one('textarea[readonly]')?.value, 'my C++ draft')
      assert.doesNotMatch(text(), /solution was not sent/)
    } else {
      assert.match(text(), /Restricted statement/)
      assert.ok(button('Submit solution'))
    }
  })
}

test('P3-02 only student changes on partially edited starter lines can be copied', async t => {
  const config = { language: 'cpp', template: 'Locked header\nSTARTER_PREFIX = ___; // STARTER_SUFFIX\nLocked tail',
    editable_lines: [{ from_line: 2, to_line: 2 }] }
  solutionDrafts('student', row).save(config, { 1: 'STARTER_PREFIX = myAnswer; // STARTER_SUFFIX' })
  let reads = 0
  const api = {
    myDeliveries: async () => [row], openAssignment: async () => ({ ...restricted, languages: [config] }),
    mySubmission: async () => {
      if (++reads === 1) throw new ApiError('', 404, 'NO_SUBMISSION')
      throw new ApiError('', 403, 'FORBIDDEN')
    },
  }
  await mount(t, h(Submission, { api, userId: 'student', id: row.id }))
  await click('Submit solution')
  await click('Confirm submission')
  assert.equal(one('textarea[readonly]')?.value, 'myAnswer')
})

test('P3-02 recovery removes an attached starter and keeps operators from new code', async () => {
  const { draftForCopy } = await vite.ssrLoadModule('/src/features/student/submissions/solution.ts')
  const config = { language: 'cpp', template: 'STARTER\n// TODO', editable_lines: [{ from_line: 1, to_line: 2 }] }
  const copy = draftForCopy([config], { cpp: { 0: 'STARTERanswer\nreturn x / y;' } })
  assert.equal(copy.cpp[0], 'answer\nreturn x / y;')
})

test('P3-02 rechecking the same revision keeps the active language when API ordering changes', async t => {
  let reads = 0
  const store = solutionDrafts('student', row)
  store.save(languages[1], { 0: 'my Python draft' })
  const api = {
    myDeliveries: async () => [row],
    openAssignment: async () => reads ? { ...problem, languages: [...languages].reverse() } : problem,
    mySubmission: async () => {
      if (++reads === 2) throw new ApiError('', 403, 'FORBIDDEN')
      throw new ApiError('', 404, 'NO_SUBMISSION')
    },
  }
  await mount(t, h(Submission, { api, userId: 'student', id: row.id }))
  await click('Submit solution')
  await click('Confirm submission')
  await click('Refresh')
  assert.equal(one('[aria-label="Language"]').selectedOptions[0].textContent, 'Python')
  assert.equal(store.restore(languages).index, 1)
})

test('P3-02 moving or duplicating starter lines cannot expose them in recovery', async () => {
  const { draftForCopy } = await vite.ssrLoadModule('/src/features/student/submissions/solution.ts')
  const config = { language: 'cpp', template: 'LOCKED\nFIRST_HINT\nSECOND_HINT\n\nabc STARTER',
    editable_lines: [{ from_line: 2, to_line: 5 }] }
  const copy = draftForCopy([config], { cpp: { 1: '  SECOND_HINT\nFIRST_HINT\nLOCKED\nabc STARTERx' } })
  assert.equal(copy.cpp[1], 'x')
})

test('P3-02 moving starter text into an empty line and adding code hides the original hint', async () => {
  const { draftForCopy } = await vite.ssrLoadModule('/src/features/student/submissions/solution.ts')
  const config = { language: 'cpp', template: 'FIRST_HINT\n\n', editable_lines: [{ from_line: 1, to_line: 3 }] }
  const copy = draftForCopy([config], { cpp: { 0: '\nFIRST_HINT // my answer\n' } })
  assert.equal(copy.cpp[0], '// my answer')
})

for (const submitted of [false, true]) {
  test('P3-02 changing revision retains the previous copy until dismissed, new receipt: ' + submitted, async t => {
    const store = solutionDrafts('student', row)
    const next = { ...row, revision_id: 'next' }
    const nextStore = solutionDrafts('student', next)
    store.save(languages[0], { 0: 'previous draft' })
    nextStore.save(languages[1], { 0: 'new draft' })
    let lists = 0
    const api = {
      myDeliveries: async () => [++lists === 1 ? row : next],
      openAssignment: async () => ({ ...problem, title: lists === 1 ? 'Old revision' : 'New revision' }),
      mySubmission: async () => {
        if (submitted && lists > 1) return receipt
        throw new ApiError('', 404, 'NO_SUBMISSION')
      },
    }
    await mount(t, h(Submission, { api, userId: 'student', id: row.id }))
    await click('Submit solution')
    await click('Confirm submission')
    await click('Refresh')
    assert.equal(one('textarea[readonly]')?.value, 'previous draft')
    assert.doesNotMatch(text(), /Old revision|New revision/)
    assert.equal(canUnload(), false)
    await click('Open updated assignment')
    assert.match(text(), /New revision/)
    assert.doesNotMatch(text(), /previous draft/)
    assert.equal(lists, 3)
    if (submitted) assert.equal(one('textarea[readonly]')?.value, 'new draft')
    else assert.deepEqual(nextStore.restore(languages).edits, { python: { 0: 'new draft' } })
  })
}

test('P3-05 leaving after a limited POST still allows assignment and receipt reads on return', async t => {
  let limited = false
  const calls = []
  const api = {
    myDeliveries: async () => { calls.push('list'); return [row] },
    openAssignment: async () => { calls.push('problem'); return problem },
    mySubmission: async () => { calls.push('receipt'); throw new ApiError('', 404, 'NO_SUBMISSION') },
    submit: async () => {
      calls.push('POST')
      limited = true
      throw new ApiError('', 429, 'LIMIT', 60000)
    },
    submitRetryAfter: () => limited ? 58000 : 0,
  }
  let show
  function Route() {
    const [visible, setVisible] = useState(true)
    show = setVisible
    return visible ? h(Submission, { api, userId: 'student', id: row.id }) : null
  }
  await mount(t, h(Route))
  await click('Load sample A')
  await click('Submit solution')
  await click('Confirm submission')
  assert.match(text(), /60 seconds/)
  await act(async () => show(false))
  await act(async () => show(true))
  assert.deepEqual(calls, ['list', 'problem', 'receipt', 'list', 'receipt', 'POST', 'list', 'problem', 'receipt'])
  assert.match(text(), /58 seconds/)
  assert.ok(button('Submit solution').disabled)
  assert.ok(!button('Run code').disabled)
  assert.match(text(), /Draft restored/)
})

for (const method of ['GET', 'POST']) {
  test('P3-09 Check status after the deadline respects only the receipt wait: ' + method, async t => {
    const now = Date.parse('2026-12-29T09:00:00Z')
    t.mock.timers.enable({ apis: ['Date', 'setInterval'], now })
    t.mock.method(window, 'setInterval', globalThis.setInterval)
    t.mock.method(window, 'clearInterval', globalThis.clearInterval)
    const closing = { ...row, deadline_at: new Date(now + 5000).toISOString() }
    const limited = new ApiError('', 429, 'LIMIT', 60_000)
    let reads = 0, writes = 0
    const api = {
      myDeliveries: async () => [closing], openAssignment: async () => problem,
      mySubmission: async () => {
        if (++reads === 2 && method === 'GET') throw limited
        if (reads === 3) return receipt
        throw new ApiError('', 404, 'NO_SUBMISSION')
      },
      submit: async () => { writes++; throw limited },
    }
    await mount(t, h(Submission, { api, userId: 'student', id: row.id }))
    await click('Load sample A')
    await click('Submit solution')
    await click('Confirm submission')
    assert.ok(button('Submit solution').disabled)
    await act(async () => t.mock.timers.tick(5000))
    assert.match(text(), /Submissions closed/)
    assert.ok(!button('Submit solution'))
    if (method === 'GET') {
      assert.ok(button('Check status').disabled)
      assert.match(text(), /55 seconds/)
      await act(async () => t.mock.timers.tick(55_000))
    }
    assert.equal(button('Check status').disabled, false)
    assert.doesNotMatch(text(), /Too many requests/)
    assert.equal(reads, 2)
    await click('Check status')
    assert.match(text(), /Submission received/)
    assert.equal(reads, 3)
    assert.equal(writes, method === 'POST' ? 1 : 0)
  })
}

test('P3-09 reopening a closed assignment ignores the remaining POST wait for receipt checks', async t => {
  let reads = 0
  const api = {
    myDeliveries: async () => [{ ...row, status: 'CLOSED' }], openAssignment: async () => problem,
    mySubmission: async () => { reads++; throw new ApiError('', 404, 'NO_SUBMISSION') },
    submitRetryAfter: () => 58_000,
  }
  await mount(t, h(Submission, { api, userId: 'student', id: row.id }))
  assert.match(text(), /Submissions closed/)
  await click('Check status')
  assert.equal(reads, 2)
  assert.ok(!button('Submit solution'))
  assert.doesNotMatch(text(), /Too many requests/)
})

test('P3-05 run limit shows the server delay without blocking submission', async t => {
  const api = {
    myDeliveries: async () => [row], openAssignment: async () => problem,
    mySubmission: async () => { throw new ApiError('', 404, 'NO_SUBMISSION') },
    tryCode: async () => { throw new ApiError('', 429, 'LIMIT_REACHED', 5000) },
  }
  await mount(t, h(Submission, { api, userId: 'student', id: row.id }))
  await click('Load sample A')
  await click('Run code')
  assert.match(text(), /5 seconds/)
  assert.ok(!button('Submit solution').disabled)
})

test('L8 opens rich editing immediately, preserves a supported TEXT sample, and confirms the lock', async t => {
  let body
  await mount(t, h(Draft, { userId: 'lecturer', api: { createRevision: async data => {
    body = data
    return { revision_id: 'abc' }
  } } }))
  await change(one('input[maxlength="160"]'), 'Demo')
  await change(one('[aria-label="Rich text"]'), '<p>Start again</p>')
  await change(one('[aria-label="Rich text"]'), '')
  await change(one('[aria-label="Rich text"]'), '<p>Add two numbers.</p>')
  await click('Student preview')
  assert.match(one('dialog[open]').textContent, /Add two numbers/)
  await act(async () => one('dialog[open] button').click())
  await click('Next: Rubric')
  assert.ok(one('.rubric-allocation'))
  await click('Save & continue')
  await decide('Cancel')
  assert.equal(body, undefined)
  await click('Save & continue')
  await decide('Save revision')
  assert.equal(body.format, 'TEXT')
  assert.equal(body.statement, 'Add two numbers.')
})

test('L8 unverified manual tests stay unselectable, with no verify or generation side effect', async t => {
  const { writes } = await setupTests(t, { origin: 'MANUAL' })
  assert.match(text(), /Manual tests for this statement/)
  assert.ok(one('tbody input[type=checkbox]').disabled)
  assert.ok(!button('Edit / Verify'))
  assert.doesNotMatch(text(), /generate Mock tests/i)
  assert.ok(!one('form.manual-tests'))
  await click('Add test')
  const [input, output] = document.querySelectorAll('.manual-tests textarea')
  await change(input, 'A')
  await change(output, 'B')
  await click('Add test case')
  assert.equal(writes.length, 1)
  assert.equal(writes[0][2].expected_output, 'B')
  assert.match(text(), /Saved without verification/)
  assert.ok(button('Next: Review').disabled)
})

test('L8 flags blank Gemini outputs and preserves the input when filtering', async t => {
  const { writes } = await setupTests(t, { expected_output: '  ' })
  assert.match(text(), /Missing expected output/)
  await change(one('.test-filter'), 'selected')
  assert.equal(one('tbody'), null)
  await change(one('.test-filter'), 'all')
  assert.match(one('tbody').textContent, /2 3/)
  await click('Edit / Verify')
  assert.ok(button('Verify').disabled)
  assert.equal(writes.length, 0)
})

test('L8 blocks approval when the same test ID was verified again in another tab', async t => {
  const { saved, writes } = await setupTests(t, { verified: true })
  await click('Select all verified tests')
  await click('Next: Review')
  await click('Approve selected (1)')
  saved.version++
  await decide('Approve tests')
  assert.equal(writes.length, 0)
  assert.ok(button('Next: Review').disabled)
})

test('L8 cancelling close preserves a manual test draft without a write', async t => {
  const { writes } = await setupTests(t)
  await click('Add test')
  await change(one('.manual-tests textarea'), 'synthetic example')
  await act(async () => one('dialog.class-modal').dispatchEvent(new window.Event('cancel', { cancelable: true })))
  await decide('Cancel')
  assert.equal(one('.manual-tests textarea').value, 'synthetic example')
  assert.deepEqual(writes, [])
})

test('L8 a failed generation still permits cleanup and an explicit retry, never verification or approval', async t => {
  const { writes } = await setupTests(t, {}, 'FAILED')
  assert.ok(button('Next: Review').disabled)
  assert.ok(button('Add test').disabled)
  assert.ok(!button('Edit / Verify'))
  await click('View')
  await click('Delete')
  await decide('Delete test')
  assert.equal(writes[0][0], 'delete')
  await click('Generate tests')
  await click('Generate with Gemini')
  await decide('Send to Gemini')
  assert.equal(writes[1][0], 'generate')
})

test('L8 editor failure keeps formatted work until explicit conversion and permits plain editing', async t => {
  window.simulateEditorFailure = true
  t.after(() => { delete window.simulateEditorFailure })
  const store = tabDraft('lecturer')
  const richHtml = '<p><strong>Keep this</strong></p>'
  store.save({ ...blankDraft(), statement: 'Original', richHtml })
  await mount(t, h(Draft, { userId: 'lecturer', api: {} }))
  const field = () => one('textarea[aria-label="Problem statement"]')
  assert.ok(field()?.readOnly)
  assert.equal(field().value, 'Keep this')
  assert.equal(store.read().richHtml, richHtml)
  await click('Convert to plain text')
  await decide('Convert text')
  assert.equal(field().readOnly, false)
  await change(field(), 'Continue here')
  assert.equal(store.read().statement, 'Continue here')
  assert.equal(store.read().richHtml, undefined)
})

test('L8 an uncertain approval requires reloading and cannot be submitted twice', async t => {
  const { api, writes } = await setupTests(t, { verified: true })
  api.approveTests = async () => {
    writes.push('approve')
    throw new ApiError('Invalid response', 502, 'INVALID_RESPONSE')
  }
  await click('Select all verified tests')
  await click('Next: Review')
  await click('Approve selected (1)')
  await decide('Approve tests')
  assert.deepEqual(writes, ['approve'])
  assert.ok(button('Approve selected (1)').disabled)
  assert.ok(button('Reload assignments'))
  assert.match(text(), /Could not confirm approval/)
  await click('Back')
  assert.ok(button('Add test').disabled)
})

test('L8 warns about unsupported manual tests again before locking the rubric', async t => {
  tabDraft('lecturer').save({ ...blankDraft(), title: 'Custom', rubricStep: true, statement: 'Find a pair.' })
  await mount(t, h(Draft, { userId: 'lecturer', api: {} }))
  await click('Save & continue')
  assert.match(confirmDialog().textContent, /Manual tests for this statement stay unverified/)
  await decide('Cancel')
})
