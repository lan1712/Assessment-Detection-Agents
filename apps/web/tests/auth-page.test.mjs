import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act, createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, useLocation } from 'react-router'
import { createServer } from 'vite'

test('Guest authentication screens', async t => {
  const vite = await createServer({
    configFile: false, envDir: false, esbuild: { jsx: 'automatic' },
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  t.after(() => vite.close())
  const { AuthPage } = await vite.ssrLoadModule('/src/features/auth/pages/AuthPage.tsx')
  const { AuthContext } = await vite.ssrLoadModule('/src/features/auth/AuthProvider.tsx')
  const render = (mode, workspace = 'v2', loading = false) => renderToStaticMarkup(
    h(MemoryRouter, null, h(AuthContext.Provider, {
      value: { mode: workspace === 'mock' ? 'mock' : 'api', workspace, loading },
    }, h(AuthPage, { mode }))))

  await t.test('API login offers theme and password controls without technical notices', () => {
    const html = render('login')
    assert.ok(html.includes('Show password') && html.includes('Welcome back'))
    assert.ok(html.includes('current-password') && html.includes('href="/register"'))
    assert.ok(!/synthetic|access token|API v2|Demo workspace role|student code/i.test(html))
    assert.ok(render('login', 'v2', true).includes('aria-busy="true"'))
  })
  await t.test('registration keeps the student fields and only mock users pick a role', () => {
    const html = render('register')
    assert.ok(html.includes('Student code') && html.includes('Confirm password'))
    assert.ok(html.includes('new-password') && html.includes('href="/login"'))
    assert.ok(!html.includes('Demo workspace role'))
    assert.ok(render('login', 'mock').includes('Demo workspace role'))
  })

  await t.test('validation focuses the first issue, submits once and preserves the return route', async context => {
    const { window } = new JSDOM('<div id="root"></div>', { url: 'http://localhost/register' })
    const { document, FormData, HTMLInputElement } = window
    Object.assign(globalThis, { window, document, FormData, HTMLInputElement, IS_REACT_ACT_ENVIRONMENT: true })
    const { createRoot } = await import('react-dom/client')
    const root = createRoot(document.querySelector('#root'))
    context.after(async () => {
      await act(async () => root.unmount())
      window.close()
    })
    const calls = []
    const auth = {
      workspace: 'v2', mode: 'api',
      registerDemo: async (...args) => { calls.push(args) },
    }
    let location
    function Screen() {
      location = useLocation()
      return h(AuthPage, { mode: location.pathname.slice(1) })
    }
    const entry = { pathname: '/register', state: { from: '/student/results' } }
    await act(async () => root.render(h(MemoryRouter, { initialEntries: [entry] },
      h(AuthContext.Provider, { value: auth }, h(Screen)))))
    const form = document.querySelector('form')
    const field = name => form.elements.namedItem(name)
    await act(async () => form.requestSubmit())
    assert.equal(document.activeElement.name, 'name')
    field('name').value = 'Example'
    field('username').value = 'student'
    field('code').value = 'S001'
    field('password').value = 'synthetic-only'
    field('confirmation').value = 'other'
    await act(async () => form.requestSubmit())
    assert.equal(document.activeElement.name, 'confirmation')
    assert.equal(calls.length, 0)
    field('confirmation').value = field('password').value
    await act(async () => { form.requestSubmit(); form.requestSubmit() })
    assert.deepEqual(calls, [['Example', 'student', 'synthetic-only', 'student', 'S001']])
    assert.equal(location.pathname, '/login')
    assert.deepEqual(location.state, entry.state)
    assert.equal(document.querySelector('[name=password]').value, '')
  })
})
