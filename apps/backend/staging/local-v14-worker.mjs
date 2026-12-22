// Local review entrypoint. The deployed Worker continues to use worker.mjs.
import { createWorker } from './worker.mjs'
import { handleV14 } from './v14-api.mjs'
import { errorResponse } from './v14-http.mjs'

const worker = createWorker(handleV14)
export default {
  async fetch(request, env) {
    const result = await worker.fetch(request, env)
    if (!new URL(request.url).pathname.startsWith('/api/v2/')) return result
    // Authentication retains its v1 envelope; v2 always exposes the v2 error DTO.
    if (!result.ok) {
      const body = await result.clone().json()
      if (body.success === false) return errorResponse(result.status,
        ({401:'UNAUTHENTICATED',403:'FORBIDDEN',503:'SERVICE_UNAVAILABLE'})[result.status] ?? 'NOT_FOUND')
    }
    return result
  },
}
