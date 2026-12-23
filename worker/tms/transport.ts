import { readRequest, readUrl, tmsOrigin, type ReadRequest } from './contracts'
import { failure, type ReadOperation, type TmsFailure, type TmsResult } from './errors'

const bodyLimit = 1024 * 1024
const fallbackCooldownMs = 60_000
const requestTimeoutMs = 2_000
const operationTimeoutMs = 6_000
const maxAttempts = 3

export const reservationValidityMs = 250
export type GrantedReservation = { allowed: true; consume: () => boolean }
export type Reservation = GrantedReservation | { allowed: false; retryAt: number }
export interface RateBudget {
  reserve(): Reservation
  deferUntil(retryAt: number): void
}

export type ReadOptions = { signal?: AbortSignal; deadline?: number; admit?: () => boolean }
export type TransportDependencies = {
  rate: RateBudget
  credential: string
  origin?: string
  fetch?: typeof fetch
  now?: () => number
  random?: () => number
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
}

export function validTmsCredential(credential: string) {
  return typeof credential === 'string' && credential.length <= 4096 && /^[A-Za-z0-9._~+/-]+=*$/.test(credential)
}

export function retryAfter(value: string | null, now: number) {
  const header = value?.trim()
  if (!header) return undefined
  if (/^[0-9]+$/.test(header)) return Math.min(Number.MAX_SAFE_INTEGER, now + Number(header) * 1000)
  const milliseconds = Date.parse(header)
  if (!Number.isFinite(milliseconds) || new Date(milliseconds).toUTCString() !== header) return undefined
  return Math.max(now, milliseconds)
}

function cancelBody(response: Response) {
  void response.body?.cancel().catch(() => {})
}

export async function boundedJson(response: Response, signal: AbortSignal) {
  if (!response.body || Number(response.headers.get('content-length')) > bodyLimit) {
    cancelBody(response)
    throw new Error('Invalid response body')
  }
  const reader = response.body.getReader()
  const abort = () => { void reader.cancel().catch(() => {}) }
  signal.addEventListener('abort', abort, { once: true })
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0
  let text = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > bodyLimit) throw new Error('Invalid response body')
      text += decoder.decode(value, { stream: true })
    }
    return JSON.parse(text + decoder.decode()) as unknown
  } catch {
    void reader.cancel().catch(() => {})
    throw new Error('Invalid response body')
  } finally {
    signal.removeEventListener('abort', abort)
    reader.releaseLock()
  }
}

export function abortable<T>(signal: AbortSignal, operation: () => Promise<T>) {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return }
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    Promise.resolve().then(() => {
      if (signal.aborted) throw signal.reason
      return operation()
    }).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

function defaultSleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, ms)
    const abort = () => { clearTimeout(timer); reject(signal.reason) }
    signal.addEventListener('abort', abort, { once: true })
  })
}

export function createReadTransport(dependencies: TransportDependencies) {
  const { rate, credential, origin = tmsOrigin, fetch: request = fetch,
    now = Date.now, random = Math.random, sleep = defaultSleep } = dependencies
  const originAllowed = origin === tmsOrigin || origin === `${tmsOrigin}/`
  const credentialAccepted = validTmsCredential(credential)
  function deadline(options: ReadOptions) {
    return Math.min(options.deadline ?? Number.MAX_SAFE_INTEGER, now() + operationTimeoutMs)
  }

  async function attempt(operation: ReadOperation, url: URL, until: number, reservation: GrantedReservation, options: ReadOptions): Promise<TmsResult<unknown>> {
    const { signal, admit } = options
    const timeout = new AbortController()
    const active = signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal
    const timer = setTimeout(() => timeout.abort(), Math.min(requestTimeoutMs, until - now()))
    let response: Response
    let dispatched = false
    let authorizationRevoked = false
    try {
      response = await abortable(active, () => {
        if (admit && !admit()) {
          authorizationRevoked = true
          throw new Error('Egress authorization revoked')
        }
        if (now() >= until || !reservation.consume() || now() >= until || active.aborted) {
          throw new Error('Egress admission expired')
        }
        if (admit && !admit()) {
          authorizationRevoked = true
          throw new Error('Egress authorization revoked')
        }
        if (now() >= until || active.aborted) throw new Error('Egress admission expired')
        dispatched = true
        return request(url, {
          method: 'GET', headers: { Authorization: `Bearer ${credential}`, Accept: 'application/json' },
          redirect: 'manual', signal: active,
        })
      })
      if (!response.ok) {
        cancelBody(response)
        const status = response.status
        const metadata = { status, dispatch: 'response_received' as const }
        if (status === 429 || (status >= 500 && status <= 599)) {
          const current = now()
          const retryAt = retryAfter(response.headers.get('retry-after'), current) ??
            (status === 429 ? current + fallbackCooldownMs : undefined)
          if (retryAt !== undefined) {
            try {
              rate.deferUntil(retryAt)
            } catch {
              return failure(operation, 'CONFIGURATION_ERROR', metadata)
            }
          }
          return failure(operation, status === 429 ? 'RATE_LIMITED' : 'TRANSIENT_NETWORK_FAILURE',
            { ...metadata, retryable: true, ...(retryAt !== undefined ? { retryAt } : {}) })
        }
        if (status === 401 || status === 403) return failure(operation, 'AUTHENTICATION_FAILED', metadata)
        if (status === 404) return failure(operation, 'NOT_FOUND_OR_INACCESSIBLE', metadata)
        if (status === 0 || (status >= 300 && status < 400)) return failure(operation, 'INVALID_RESPONSE', metadata)
        return failure(operation, 'PROVIDER_REJECTED', metadata)
      }
      try {
        return { ok: true, value: await abortable(active, () => boundedJson(response, active)) }
      } catch {
        if (active.aborted) throw new Error('Read interrupted')
        return failure(operation, 'INVALID_RESPONSE', { status: response.status, dispatch: 'response_received' })
      }
    } catch {
      const code = signal?.aborted || authorizationRevoked ? 'ABORTED' : timeout.signal.aborted || !dispatched ? 'TIMEOUT' : 'TRANSIENT_NETWORK_FAILURE'
      return failure(operation, code, { dispatch: dispatched ? 'attempted' : 'not_dispatched', retryable: dispatched && code !== 'ABORTED' })
    } finally {
      clearTimeout(timer)
    }
  }

  async function get(input: ReadRequest, options: ReadOptions = {}): Promise<TmsResult<unknown>> {
    const parsed = readRequest.safeParse(input)
    if (!parsed.success) return failure('ndr', 'INVALID_REQUEST')
    const { operation } = parsed.data
    if (!originAllowed || !credentialAccepted || !rate) return failure(operation, 'CONFIGURATION_ERROR')
    const url = readUrl(parsed.data)
    const until = deadline(options)
    if (!Number.isFinite(until)) return failure(operation, 'INVALID_REQUEST')

    // A subsequent cooldown can postpone another retry but cannot erase an attempted failure.
    let attemptedFailure: TmsFailure | undefined
    for (let index = 0; index < maxAttempts; index++) {
      if (options.signal?.aborted || (options.admit && !options.admit())) return failure(operation, 'ABORTED')
      if (now() >= until) return failure(operation, 'TIMEOUT')
      let reservation
      try {
        reservation = rate.reserve()
      } catch {
        return failure(operation, 'CONFIGURATION_ERROR')
      }
      if (options.signal?.aborted || (options.admit && !options.admit())) return failure(operation, 'ABORTED')
      if (now() >= until) return failure(operation, 'TIMEOUT')
      if (!reservation.allowed) {
        if (attemptedFailure) return { ...attemptedFailure, retryAt: reservation.retryAt }
        return failure(operation, 'DEFERRED', { retryAt: reservation.retryAt, retryable: true })
      }
      const result = await attempt(operation, url, until, reservation, options)
      if (result.ok || !result.retryable) return result
      if (result.code !== 'RATE_LIMITED') attemptedFailure = result
      const backoff = 100 * 2 ** index + Math.floor(100 * Math.max(0, Math.min(1, random())))
      const retryAt = Math.max(result.retryAt ?? 0, now() + backoff)
      if (result.retryAt !== undefined && retryAt >= until) {
        if (attemptedFailure) return { ...attemptedFailure, retryAt: result.retryAt }
        return failure(operation, 'DEFERRED', {
          dispatch: result.dispatch, status: result.status, retryAt: result.retryAt, retryable: true,
        })
      }
      if (index === maxAttempts - 1 || retryAt >= until) return attemptedFailure && result.code === 'RATE_LIMITED'
        ? { ...attemptedFailure, ...(result.retryAt === undefined ? {} : { retryAt: result.retryAt }) }
        : result
      const remaining = new AbortController()
      const active = options.signal ? AbortSignal.any([options.signal, remaining.signal]) : remaining.signal
      const timer = setTimeout(() => remaining.abort(), until - now())
      try {
        await abortable(active, () => sleep(Math.max(0, retryAt - now()), active))
      } catch {
        return failure(operation, options.signal?.aborted ? 'ABORTED' : 'TIMEOUT', { dispatch: result.dispatch })
      } finally {
        clearTimeout(timer)
      }
    }
    return failure(operation, 'TIMEOUT')
  }
  return { get, deadline }
}
