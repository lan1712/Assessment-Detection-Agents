import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act, createElement as h } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { createServer } from 'vite'

const { window } = new JSDOM('<main></main>', { url: 'http://localhost/', pretendToBeVisual: true })
Object.assign(globalThis, { window, document: window.document, sessionStorage: window.sessionStorage,
  Element: window.Element, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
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
      export default function Input({ value, onChange }) {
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
async function mount(t, element) {
  const router = createMemoryRouter([{ path: '*', element }])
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
  assert.equal(confirm.mock.callCount(), 1)
  assert.equal(store.read().statement, limit)
  assert.equal(store.read().richHtml, undefined)
})
