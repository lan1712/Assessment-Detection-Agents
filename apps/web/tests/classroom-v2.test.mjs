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
  assert.match(classroomError(new ApiError('private', 400), 'invite'), /generate.*class code/i)
  assert.match(classroomError(new ApiError('private', 409, 'CODE_ALREADY_ISSUED'), 'invite'), /already issued/i)
  assert.doesNotMatch(classroomError(new TypeError('private'), 'invite'), /private|student codes/i)
  assert.match(classroomError(new TypeError('private'), 'write'), /before trying again/)
  assert.doesNotMatch(classroomError(new ApiError('private', 503), 'read'), /private/)
})

test('TV5 v2 uses staging limits on both class forms and the roster', async () => {
  const { studentCodes, className } = await vite.ssrLoadModule('/src/features/classes/classroom.ts')
  assert.equal(studentCodes(Array.from({length:40}, (_,i)=>String(i)).join(',')).length,40)
  assert.deepEqual(studentCodes('a'.repeat(40)),['a'.repeat(40)])
  assert.throws(()=>studentCodes('a'.repeat(41)))
  assert.throws(()=>studentCodes(Array.from({length:41}, (_,i)=>String(i)).join(',')))
  assert.equal(className(' '+'a'.repeat(160)), 'a'.repeat(160))
  for (const name of ['  ','a'.repeat(161)]) assert.throws(()=>className(name))
})

test('class read errors give safe recovery instructions for unavailable API responses', async () => {
  const { classroomError } = await vite.ssrLoadModule('/src/features/classes/classroom.ts')
  const { ApiError } = await vite.ssrLoadModule('/src/shared/api/errors.ts')
  for (const [status, code, pattern] of [
    [401, 'UNAUTHORIZED', /sign in/i], [403, 'FORBIDDEN', /permission/i],
    [429, 'RATE_LIMIT', /30 seconds/], [501, 'UNAVAILABLE', /not available/i],
    [504, 'REQUEST_TIMEOUT', /timed out/i], [502, 'INVALID_RESPONSE', /unexpected/i],
  ]) {
    const message = classroomError(new ApiError('private trace', status, code, 30000), 'read')
    assert.match(message, pattern)
    assert.doesNotMatch(message, /private trace/)
  }
})
