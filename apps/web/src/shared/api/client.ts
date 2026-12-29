import { ApiError } from './errors.ts'

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL

type Access = { accessToken: string; expiresAt?: number }
type Session = {
  key: string
  access: Access
  expire: () => void
  renew?: () => Promise<Access>
  pending?: Promise<void>
  closing?: boolean
}

// Components keep a stable session key. Rotating the bearer must not remount forms.
let active: Session | undefined

export function onSessionExpired(token: string, expire: () => void, renew?: Session['renew'], expiresAt?: number) {
  const session: Session = { key: token, access: { accessToken: token, expiresAt }, expire, renew }
  active = session
  return () => { if (active === session) active = undefined }
}

function expireSession(session: Session) {
  if (active !== session || session.closing) return
  active = undefined
  session.expire()
}

function renewOnce(session: Session) {
  if (!session.pending) {
    session.pending = session.renew!().then(next => {
      if (active === session) session.access = next
    }).catch(error => {
      if (error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError')
        || (error instanceof ApiError && (error.status === 429 || error.status >= 500 || error.status === 0))) {
        // No business request was accepted. Keep drafts and don't enter upload reconciliation.
        throw new ApiError('Session renewal is temporarily unavailable. Please try again.', 0,
          'REFRESH_UNAVAILABLE', error instanceof ApiError ? error.retryAfterMs : undefined)
      }
      expireSession(session)
      throw error
    }).finally(() => { session.pending = undefined })
  }
  return session.pending
}

export async function beginLogout(token: string) {
  const session = active
  if (!session || session.key !== token) return token
  session.closing = true
  // Wait for cookie rotation before sending logout; never renew a logout request.
  await session.pending?.catch(() => {})
  return session.access.accessToken
}

export function cancelLogout(token: string) {
  if (active?.key === token) active.closing = false
}

type ApiRequestOptions = Omit<RequestInit, 'body'> & {
  body?: BodyInit | Record<string, unknown> | null
  token?: string
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const timeout = AbortSignal.timeout(30000)
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout
  try {
    return await request<T>(path, { ...options, signal })
  } catch (cause) {
    if (options.signal?.aborted) throw options.signal.reason
    if (timeout.aborted) throw new ApiError('Request timed out. Check the latest status before trying again.', 504, 'REQUEST_TIMEOUT')
    if (cause instanceof TypeError) throw new TypeError('Connection failed. Check your network and try again.')
    throw cause
  }
}

async function request<T>(path: string, options: ApiRequestOptions): Promise<T> {
  if (!apiBaseUrl?.trim()) throw new ApiError('VITE_API_BASE_URL is not configured.', 0, 'API_NOT_CONFIGURED')

  const { token, body, headers: requestHeaders, ...requestOptions } = options
  const headers = new Headers(requestHeaders)
  headers.set('Accept', 'application/json')
  const session = token && active?.key === token && !path.startsWith('/api/v1/auth/') ? active : undefined
  function checkSession() {
    requestOptions.signal?.throwIfAborted()
    if (session && (active !== session || session.closing)) throw new DOMException('Session changed', 'AbortError')
  }
  checkSession()
  if (session?.renew && (session.pending || (session.access.expiresAt ?? Infinity) <= Date.now() + 30000)) {
    await renewOnce(session)
    checkSession()
  }
  const sent = session?.access
  if (token) headers.set('Authorization', `Bearer ${sent?.accessToken ?? token}`)

  let requestBody: BodyInit | null | undefined
  if (body && typeof body === 'object' && !(body instanceof FormData) && !(body instanceof Blob) && !(body instanceof URLSearchParams)) {
    headers.set('Content-Type', 'application/json')
    requestBody = JSON.stringify(body)
  } else {
    requestBody = body as BodyInit | null | undefined
  }

  const normalizedBaseUrl = apiBaseUrl === '/' ? '' : apiBaseUrl.replace(/\/$/, '')
  const send = () => fetch(`${normalizedBaseUrl}${path}`, { ...requestOptions, body: requestBody, headers })
  let response = await send()
  checkSession()
  if (response.status === 401 && session) {
    const failure = await response.clone().json().catch(() => null)
    checkSession()
    const code = failure?.error?.code ?? (path.startsWith('/api/v2/') ? failure?.code : undefined)
    if (!session.renew || (code && code !== 'TOKEN_EXPIRED')) {
      if (session.access === sent) expireSession(session)
    }
    else {
      if (session.access === sent) await renewOnce(session)
      checkSession()
      // Only reads can be replayed. A write always needs a new explicit user action.
      if (['GET', 'HEAD'].includes((requestOptions.method ?? 'GET').toUpperCase())) {
        const retryAccess = session.access
        headers.set('Authorization', 'Bearer ' + retryAccess.accessToken)
        response = await send()
        checkSession()
        if (response.status === 401 && session.access === retryAccess) expireSession(session)
      } else {
        throw new ApiError('Session renewed. Your action was not applied. Please try again.', 401, 'SESSION_RENEWED')
      }
    }
  }
  const responseText = await response.text()
  if (response.ok) checkSession()
  let payload: unknown
  try {
    payload = responseText ? JSON.parse(responseText) : undefined
  } catch {
    payload = responseText
  }

  if (!response.ok) {
    const error = payload && typeof payload === 'object' && 'error' in payload ? payload.error : payload
    const record = error && typeof error === 'object' ? error as Record<string, unknown> : undefined
    const message = typeof record?.message === 'string' ? record.message : typeof record?.detail === 'string' ? record.detail : `Request failed (${response.status}).`
    const code = typeof record?.code === 'string' ? record.code : undefined
    const retry = response.headers.get('Retry-After')
    // Date.parse also accepts bare numbers and ISO dates that are not HTTP dates.
    const httpDate = retry && /^[A-Za-z]{3,9},? .+ \d\d:\d\d:\d\d (GMT|\d{4})$/.test(retry)
    const wait = retry && /^\d+$/.test(retry) ? Number(retry) * 1000
      : httpDate ? Date.parse(retry.endsWith('GMT') ? retry : retry + ' GMT') - Date.now() : NaN
    const delay = Number.isFinite(wait) ? Math.max(0, wait) : undefined
    if (path.startsWith('/api/v2/')) {
      const requestId = typeof record?.request_id === 'string' ? record.request_id : undefined
      const batchId = typeof record?.batch_id === 'string' ? record.batch_id : undefined
      const safeMessage = response.status === 409 ? 'The state changed. Refresh before trying again.'
        : response.status === 429 ? 'Too many requests. Please try again later.'
        : response.status === 403 ? 'You do not have permission to perform this action.'
        : response.status >= 500 ? 'Service temporarily unavailable. Check the latest status before trying again.'
        : 'Request failed (' + response.status + ').'
      throw new ApiError(safeMessage, response.status, code, delay, requestId, batchId)
    }
    const safe = response.status === 403 ? 'You do not have permission to perform this action.'
      : response.status === 429 ? 'Too many requests. ' + (delay ? 'Try again in ' + Math.ceil(delay / 1000) + ' seconds.' : 'Please try again later.')
      : response.status >= 500 ? 'Service temporarily unavailable. Check the latest status before trying again.'
      : message
    throw new ApiError(safe, response.status, code, delay)
  }

  return payload as T
}
