import { createTmsClient } from '../worker/tms/client'
import { tmsOrigin } from '../worker/tms/contracts'
import { defaultLimit, sqliteRateBudget } from '../worker/tms/rate-limit'
import { reservationValidityMs, type RateBudget } from '../worker/tms/transport'
import { verificationLedger } from './ledger'
import { manifestDigest, current, syntheticCredential, type Manifest, type Operation, type ReadOperation } from './manifest'

type Ledger = ReturnType<typeof verificationLedger>
type Intercept = (outbound: Request) => Promise<Response>
type Hooks = {
  now?: () => number
  beforeInvoke?: () => void
  beforeConsumption?: () => void
  beforeRateConsumption?: () => void
  fixtureWire?: (request: Request) => Request
}

const denied = (code: string) => ({ ok: false as const, code })

function approvedUrl(operation: ReadOperation) {
  const url = new URL(operation.path, tmsOrigin)
  if (operation.id === 'B01') {
    const { status, page, per_page, awb } = operation.query
    url.search = new URLSearchParams({ status, page: String(page), per_page: String(per_page), awb }).toString()
  }
  return url.href
}

function authorizedWire(operation: ReadOperation, outbound: Request) {
  return outbound.method === operation.method && outbound.url === approvedUrl(operation) &&
    outbound.redirect === 'manual' && outbound.body === null &&
    [...outbound.headers.keys()].every((name) => name === 'accept' || name === 'authorization') &&
    outbound.headers.get('Accept') === 'application/json' &&
    outbound.headers.get('Authorization') === 'Bearer ' + syntheticCredential
}

export class VerificationRunner {
  private ledger: Ledger
  private rate: RateBudget

  constructor(storage: DurableObjectStorage, private approvals: ReadonlySet<string>,
    private intercept: Intercept | undefined, private hooks: Hooks = {}) {
    this.ledger = verificationLedger(storage)
    this.rate = sqliteRateBudget(storage, defaultLimit, hooks.now)
  }

  private now() { return this.hooks.now?.() ?? Date.now() }

  async inspect(manifest: Manifest) {
    const digest = await manifestDigest(manifest)
    return this.approvals.has(digest) && this.ledger.bound(manifest, digest)
      ? { ok: true as const, evidence: this.ledger.inspect(manifest) } : denied('AUTHORIZATION_UNRECOGNIZED')
  }

  async run(manifest: Manifest, id: Operation['id'], signal: AbortSignal) {
    if (manifest.mode !== 'synthetic') return denied('MODE_DENIED')
    if (!this.intercept) return denied('INTERCEPT_REQUIRED')
    if (!current(manifest, this.now())) return denied('AUTHORIZATION_EXPIRED')
    const digest = await manifestDigest(manifest)
    if (!this.approvals.has(digest)) return denied('APPROVAL_REQUIRED')
    const operation = manifest.operations.find((item) => item.id === id)
    if (!operation) return denied('OPERATION_NOT_APPROVED')

    try {
      const before = this.ledger.begin(manifest, digest, operation, this.now())
      if (before) return denied(before)
      const stop = operation.id === 'C01' ? undefined : await this.read(manifest, digest, operation, this.intercept, signal)
      this.ledger.finish(manifest, operation, stop)
      const evidence = this.ledger.inspect(manifest)
      return stop ? { ...denied(stop), evidence } : { ok: true as const, evidence }
    } catch {
      // A started operation with an incomplete durable record is never resumed automatically.
      return denied('EVIDENCE_UNAVAILABLE')
    }
  }

  private async read(manifest: Manifest, digest: string, operation: ReadOperation, intercept: Intercept, signal: AbortSignal) {
    let stop: string | undefined
    let consumedRate = false
    let reservedAt = 0
    let attempted = false
    let observedStatus = 0
    const deadline = Math.min(manifest.expiresAt, this.now() + manifest.operationTimeoutMs)
    const admit = () => {
      if (stop) return false
      stop = this.ledger.admissible(manifest, digest, operation, this.now())
      return !stop
    }
    const rate: RateBudget = {
      reserve: () => {
        consumedRate = false
        reservedAt = this.now()
        if (attempted && observedStatus !== 429 && (observedStatus < 500 || observedStatus > 599)) {
          stop = 'RETRY_NOT_APPROVED'
          return { allowed: false, retryAt: reservedAt }
        }
        const reservation = this.rate.reserve()
        if (!reservation.allowed) return reservation
        return { allowed: true, consume: () => {
          this.hooks.beforeRateConsumption?.()
          consumedRate = reservation.consume()
          if (!consumedRate) stop = 'RATE_RESERVATION_REJECTED'
          return consumedRate
        } }
      },
      deferUntil: (until) => this.rate.deferUntil(until),
    }
    const guardedFetch: typeof fetch = async (input, init) => {
      const native = new Request(input, init)
      const outbound = this.hooks.fixtureWire?.(native) ?? native
      if (!consumedRate || outbound.signal.aborted || !authorizedWire(operation, outbound)) {
        stop = outbound.signal.aborted ? 'ABORTED' : 'OUTBOUND_SCOPE_REJECTED'
        throw new Error(stop)
      }
      consumedRate = false
      const started = this.now()
      if (started < reservedAt || started - reservedAt > reservationValidityMs) {
        stop = 'RATE_RESERVATION_REJECTED'
        throw new Error(stop)
      }
      let attempt: ReturnType<Ledger['consume']>
      try {
        this.hooks.beforeConsumption?.()
        attempt = this.ledger.consume(manifest, digest, operation, started)
      } catch {
        stop = 'EVIDENCE_UNAVAILABLE'
        throw new Error(stop)
      }
      if ('denial' in attempt) {
        stop = attempt.denial
        throw new Error(stop)
      }
      try {
        this.hooks.beforeInvoke?.()
      } catch {
        stop = 'INTERRUPTED_BEFORE_INTERCEPT'
        throw new Error(stop)
      }

      // Recheck immediately after the durable write. Any interruption retains the row.
      const beforeFetch = this.now()
      if (outbound.signal.aborted || !current(manifest, beforeFetch)) {
        stop = outbound.signal.aborted ? 'ABORTED' : 'AUTHORIZATION_EXPIRED'
        throw new Error(stop)
      }
      if (beforeFetch < reservedAt || beforeFetch - reservedAt > reservationValidityMs || beforeFetch >= deadline) {
        stop = beforeFetch >= deadline ? 'TIMEOUT' : 'RATE_RESERVATION_REJECTED'
        throw new Error(stop)
      }
      let pending: Promise<Response>
      attempted = true
      observedStatus = 0
      const interrupted = () => {
        const error = signal.aborted ? 'CALLER_ABORTED' : 'TIMEOUT'
        stop = signal.aborted ? 'ABORTED' : 'TIMEOUT'
        try {
          this.ledger.failedStart(attempt.id, error, Math.max(0, this.now() - started))
        } catch {
          stop = 'EVIDENCE_UNAVAILABLE'
        }
      }
      outbound.signal.addEventListener('abort', interrupted, { once: true })
      try {
        pending = intercept(outbound)
      } catch {
        pending = Promise.reject(new Error('Synthetic response unavailable'))
      }
      const captured = pending.then(
        (value) => ({ ok: true as const, value }),
        () => ({ ok: false as const }),
      )
      try {
        this.ledger.invoked(attempt.id, this.now())
      } catch {
        outbound.signal.removeEventListener('abort', interrupted)
        stop = 'EVIDENCE_UNAVAILABLE'
        throw new Error(stop)
      }
      const result = await captured
      outbound.signal.removeEventListener('abort', interrupted)
      if (outbound.signal.aborted) {
        if (result.ok) void result.value.body?.cancel().catch(() => undefined)
        throw new Error(stop ?? 'ABORTED')
      }
      if (!result.ok) {
        const error = 'TRANSPORT_UNAVAILABLE'
        stop = error
        try {
          this.ledger.failedStart(attempt.id, error, Math.max(0, this.now() - started))
        } catch {
          stop = 'EVIDENCE_UNAVAILABLE'
        }
        throw new Error(stop ?? 'TRANSPORT_UNAVAILABLE')
      }
      const response = result.value
      observedStatus = response.status
      try {
        this.ledger.response(attempt.id, response.status, Math.max(0, this.now() - started))
      } catch {
        stop = 'EVIDENCE_UNAVAILABLE'
        void response.body?.cancel().catch(() => undefined)
        throw new Error(stop)
      }
      return response
    }
    const client = createTmsClient({ credential: syntheticCredential, rate, fetch: guardedFetch, now: this.hooks.now })
    const options = { deadline, signal, admit }
    if (operation.id === 'A01') {
      const result = await client.getShipment(manifest.awb, options)
      if (!current(manifest, this.now())) return 'AUTHORIZATION_EXPIRED'
      if (!result.ok) return stop ?? result.code
      if (result.value.awb !== manifest.awb || result.value.status !== 'NDR' || result.value.opted_out !== false) return 'SHIPMENT_NOT_ELIGIBLE'
    } else {
      const { status, page, awb } = operation.query
      const result = await client.listNdrPage({ status, page, awb }, options)
      if (!current(manifest, this.now())) return 'AUTHORIZATION_EXPIRED'
      if (!result.ok) return stop ?? result.code
      if (result.value.next_page !== null || result.value.data.length !== 1 || result.value.data[0].awb !== awb) {
        return 'NDR_EVIDENCE_CONFLICT'
      }
    }
  }
}
