import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

test('API client accepts the root-relative base URL', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    envDir: false,
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/') },
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  t.after(() => vite.close())
  const { apiRequest } = await vite.ssrLoadModule('/src/shared/api/client.ts')
  let requestedUrl
  t.mock.method(globalThis, 'fetch', async url => {
    requestedUrl = url
    return Response.json({ success: true })
  })

  await apiRequest('/api/v1/assignments')
  assert.equal(requestedUrl, '/api/v1/assignments')
})
