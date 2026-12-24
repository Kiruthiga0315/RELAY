import { classifyMutation, tmsEndpoints, tmsOrigin, type PreparedMutation } from '../tms/contracts'
import { reservationValidityMs, retryAfter, validTmsCredential, type RateBudget } from '../tms/transport'

export function hasFreshReservation(reservedAt: number, now: number) {
  return now >= reservedAt && now - reservedAt <= reservationValidityMs
}

export function mutationUrl(request: PreparedMutation) {
  const suffix = tmsEndpoints.mutations[request.kind]
  const path = `/v1/shipments/${encodeURIComponent(request.awb)}/${suffix}`
  if (!suffix || request.method !== 'POST' || request.contentType !== 'application/json' ||
      request.path !== path || !request.awb || /[/%\\]/u.test(request.awb) ||
      new TextEncoder().encode(request.body).length > 16_384) throw new Error('Invalid persisted request')
  const url = new URL(path, tmsOrigin)
  if (url.pathname !== path || url.origin !== tmsOrigin) throw new Error('Invalid persisted request')
  return url
}

// This module is only invoked by the journal after its synchronous dispatch claim.
export async function sendMutation(fetcher: typeof fetch, url: URL, credential: string,
  request: PreparedMutation, key: string, rate: RateBudget, signal: AbortSignal, admit: () => boolean) {
  if (signal.aborted || url.href !== mutationUrl(request).href || !validTmsCredential(credential)) return { kind: 'not_dispatched' as const }
  if (!admit() || signal.aborted) return { kind: 'not_dispatched' as const }
  let abort: (() => void) | undefined
  try {
    const response = await Promise.race([
      fetcher(url, {
        method: 'POST', redirect: 'manual', signal, body: request.body,
        headers: { Authorization: `Bearer ${credential}`, 'Content-Type': request.contentType, 'Idempotency-Key': key },
      }),
      new Promise<never>((_, reject) => {
        abort = () => reject(new Error('Mutation deadline'))
        if (signal.aborted) abort()
        else signal.addEventListener('abort', abort, { once: true })
      }),
    ])
    // Write responses are discarded entirely. Verification only consumes an independent GET.
    void response.body?.cancel().catch(() => {})
    if (response.status === 429 || response.status >= 500) {
      const now = Date.now()
      const deadline = retryAfter(response.headers.get('retry-after'), now) ?? (response.status === 429 ? now + 60_000 : undefined)
      if (deadline !== undefined) rate.deferUntil(deadline)
    }
    return classifyMutation({ kind: 'response', status: response.status })
  } catch {
    return { kind: 'write_uncertain' as const }
  } finally {
    if (abort) signal.removeEventListener('abort', abort)
  }
}
