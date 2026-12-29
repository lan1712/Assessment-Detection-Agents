import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act, createElement as h } from 'react'
import { createServer } from 'vite'

const { window } = new JSDOM('<html lang="en"><body></body></html>', { url: 'http://localhost/' })
Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = await import('react-dom/client')
const vite = await createServer({
  configFile: false, envDir: false, server: { middlewareMode: true, hmr: false, watch: null },
})
after(async () => { await vite.close(); window.close() })

async function mount(t, extra = null) {
  const { LanguageProvider, LanguagePicker, useLanguage } = await vite.ssrLoadModule('/src/i18n/LanguageProvider.tsx')
  function Page() {
    const { t, ui } = useLanguage()
    return h('div', null, h(LanguagePicker), h('span', null, t('logout')), h('input'),
      h('nav', null, ['My assignments', 'My results', 'My classes'].map(ui).join(' / ')),
      h('p', null, ui('Too many requests. Try again in 55 seconds.')))
  }
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
  })
  await act(async () => root.render(h(LanguageProvider, null, h(Page), extra)))
  return host
}

async function choose(host, value) {
  const select = host.querySelector('select')
  select.value = value
  await act(async () => select.dispatchEvent(new window.Event('change', { bubbles: true })))
}

test('language defaults to English, updates without remounting and survives reopening', async t => {
  window.localStorage.setItem('codentity:language', 'invalid')
  const page = await mount(t)
  assert.equal(page.querySelector('select').value, 'en')
  assert.equal(page.querySelector('select').getAttribute('aria-label'), 'Interface language')
  const input = page.querySelector('input')
  input.value = 'unsaved'
  await choose(page, 'vi')
  assert.equal(document.documentElement.lang, 'vi')
  assert.equal(page.querySelector('select').getAttribute('aria-label'), 'Ngôn ngữ giao diện')
  assert.match(page.textContent, /Đăng xuất/)
  assert.equal(page.querySelector('nav').textContent, 'Bài tập / Kết quả / Lớp học')
  assert.match(page.querySelector('p').textContent, /55 giây/)
  assert.equal(page.querySelector('input').value, 'unsaved')
  const reopened = await mount(t)
  assert.equal(reopened.querySelector('select').value, 'vi')
  await choose(reopened, 'en')
  assert.equal(reopened.querySelector('nav').textContent, 'My assignments / My results / My classes')
  assert.equal(document.documentElement.lang, 'en')
  assert.match(reopened.textContent, /Log out/)
  assert.equal(window.localStorage.getItem('codentity:language'), 'en')
})

test('all compact pagination controls and class hints are localized', async () => {
  const { vietnamese } = await vite.ssrLoadModule('/src/i18n/interface.vi.ts')
  for (const item of ['class', 'student', 'delivery', 'submission']) {
    for (const label of [item + ' pages', 'Previous ' + item + ' page', 'Next ' + item + ' page']) {
      assert.notEqual(vietnamese(label), label)
    }
  }
  assert.match(vietnamese('e.g. Algorithms 01'), /^Ví dụ/)
})

test('lecturer setup translates each step in place and preserves its selection', async t => {
  window.HTMLElement.prototype.scrollIntoView = () => {}
  t.after(() => { delete window.HTMLElement.prototype.scrollIntoView })
  const { SetupSteps } = await vite.ssrLoadModule('/src/features/lecturer/assignments/v2/SetupSteps.tsx')
  const page = await mount(t, h(SetupSteps, { step: 2, limit: 2, busy: false, go: assert.fail }))
  const current = page.querySelector('[aria-current="step"]')
  await choose(page, 'vi')
  assert.match(current.textContent, /Ca kiểm thử/)
  assert.equal(page.querySelector('[aria-current="step"]'), current)
  assert.doesNotMatch(page.querySelector('.setup-steps').textContent, /Assignment details|Rubric|Review/)
  await choose(page, 'en')
  assert.match(current.textContent, /Test cases/)
})

test('lecturer actions and public API errors distinguish grading, publication and verification', async () => {
  const { vietnamese } = await vite.ssrLoadModule('/src/i18n/interface.vi.ts')
  assert.equal(vietnamese('Start grading?'), 'Bắt đầu chấm bài?')
  assert.equal(vietnamese('Publish score?'), 'Công bố điểm?')
  assert.equal(vietnamese('Verify test'), 'Xác minh ca kiểm thử')
  assert.equal(vietnamese('The judge is unavailable.'), 'Hệ thống chấm bài hiện không khả dụng.')
  assert.equal(vietnamese('Synthetic title'), 'Synthetic title')
  assert.equal(vietnamese('Assigned to My assignments.'), 'Đã giao cho My assignments.')
  assert.equal(vietnamese('cpp: Editable ranges overlap.'), 'C++: Các khoảng dòng được phép sửa bị trùng.')
})

test('wrong source file messages name the required extension in Vietnamese', async () => {
  const { vietnamese } = await vite.ssrLoadModule('/src/i18n/interface.vi.ts')
  for (const ext of ['.cpp', '.py']) {
    assert.equal(vietnamese('Choose a ' + ext + ' file.'), 'Chọn tệp ' + ext + '.')
  }
})

test('language can change in memory when storage is blocked', async t => {
  const blocked = () => { throw new Error('Storage unavailable') }
  t.mock.method(window.Storage.prototype, 'getItem', blocked)
  t.mock.method(window.Storage.prototype, 'setItem', blocked)
  const page = await mount(t)
  assert.equal(page.querySelector('select').value, 'en')
  await choose(page, 'vi')
  assert.match(page.textContent, /Đăng xuất/)
})
