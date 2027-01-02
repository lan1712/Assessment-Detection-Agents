import { generateApprovedViva, generateKadaneViva } from './gemini-viva-qa.mjs'
import { generate } from './gemini105.mjs'

// Only the staging API can invoke this Worker via a private service binding.
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname
    if (path === '/internal/viva/approved') return generateApprovedViva(request, env)
    if (path === '/internal/viva/kadane-qa') return generateKadaneViva(request, env)
    if (path !== '/internal/test-drafts') return new Response(null, { status: 404 })
    if (request.method !== 'POST') return new Response(null, { status: 405 })
    const body = await request.json().catch(() => null)
    if (!body || Object.keys(body).length !== 2 || typeof body.statement !== 'string' ||
        !body.statement.trim() || body.statement.length > 20000 ||
        !Number.isInteger(body.count) || body.count < 1 || body.count > 10) {
      return new Response(null, { status: 400 })
    }
    try {
      const rows = await generate(env.GEMINI_TEST_GEN, body.statement, body.count)
      return Response.json(rows, { headers: { 'Cache-Control': 'no-store' } })
    } catch (err) {
      if (err instanceof Response) return err
      return Response.json({ code: 'AI_OUTCOME_UNKNOWN' }, { status: 502 })
    }
  },
}
