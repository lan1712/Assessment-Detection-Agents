import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { createServer } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'

const vite = await createServer({ configFile: false, envDir: false,
  server: { middlewareMode: true, hmr: false, watch: null } })
after(() => vite.close())

test('student enters only the v2 invitation; no roster controls or mock code', async () => {
  const { default: Classes } = await vite.ssrLoadModule('/src/features/classes/V2Classes.tsx')
  const render = role => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Classes, { role, api: {} })))
  const student = render('student')
  assert.match(student, /Join class/)
  assert.match(student, /Class code/)
  assert.doesNotMatch(student, /Create class|Student codes|Generate code|8-character/)
  assert.match(render('lecturer'), /Create class/)
  assert.doesNotMatch(render('lecturer'), /Join class/)
})

test('student codes preserve leading zeros, deduplicate and reject invalid batches without truncation', async () => {
  const { studentCodes } = await vite.ssrLoadModule('/src/features/classes/classroom.ts')
  assert.deepEqual(studentCodes(' 0001, 0002;0001\nSV003 '), ['0001', '0002', 'SV003'])
  assert.throws(() => studentCodes(' , ; '))
  assert.throws(() => studentCodes('0001,' + 'a'.repeat(65)))
  assert.throws(() => studentCodes(Array.from({ length: 201 }, (_, i) => String(i)).join(',')))
})

test('join errors distinguish expired code from permission and ambiguous writes', async () => {
  const { classroomError } = await vite.ssrLoadModule('/src/features/classes/classroom.ts')
  const { ApiError } = await vite.ssrLoadModule('/src/shared/api/errors.ts')
  assert.match(classroomError(new ApiError('private', 404), 'join'), /expired/)
  assert.match(classroomError(new ApiError('private', 403), 'join'), /permission/)
  assert.match(classroomError(new TypeError('private'), 'write'), /before trying again/)
  assert.doesNotMatch(classroomError(new ApiError('private', 503), 'read'), /private/)
})
