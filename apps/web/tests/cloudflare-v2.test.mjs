import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { resolveConfig } from 'vite'

test('Cloudflare v2 rejects the old workspace, mock auth and cross-origin builds', async t => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const build = () => resolveConfig({ root, mode: 'cloudflare', envDir: 'tests/no-env' }, 'build')
  const valid = { VITE_AUTH_MODE: 'api', VITE_API_BASE_URL: '/', VITE_TV5_V2: '1', VITE_STAGE_AUTH: '0' }
  const previous = { ...process.env }
  t.after(() => {
    for (const key of Object.keys(valid)) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  })
  Object.assign(process.env, valid)
  await build()
  delete process.env.VITE_STAGE_AUTH
  await build()
  for (const [key, value] of Object.entries({
    VITE_STAGE_AUTH: '1', VITE_TV5_V2: '', VITE_AUTH_MODE: 'mock', VITE_API_BASE_URL: 'https://example.invalid/',
  })) {
    process.env[key] = value
    await assert.rejects(build, new RegExp(key))
    process.env[key] = valid[key]
  }
})
