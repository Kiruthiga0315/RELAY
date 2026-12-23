import { classifyMutation, readUrl, responseSchemas, tmsOrigin, type PreparedMutation, type ReadResponses } from '../tms/contracts'
import { defaultLimit, sqliteRateBudget } from '../tms/rate-limit'
import { abortable, boundedJson, reservationValidityMs, retryAfter } from '../tms/transport'
import { approvedReattempt, syntheticWriteGrant, writeDigest, type SyntheticWriteGrant } from './synthetic-write-grant'
import { effectMatches, eligible } from './policy'

type ShipmentStage = 'admission' | 'proposal' | 'preflight'
export type WriteStage = ShipmentStage | 'ndr' | 'post' | 'readback'
type Phase = WriteStage | 'confirmation' | 'terminal'
type Readback = 'OBSERVED' | 'CONFLICT' | 'ABSENT' | 'READ_UNAVAILABLE'
type Run = { grant: string; phase: Phase; clock: number; outcome: Readback | null; proposal: string | null; conversation: string | null }
type Start = { ordinal: number; stage: WriteStage; invoked: number | null; status: number | null; result: string | null }
type Gate = { deadline: number; current: () => boolean; fence?: number; claim?: () => boolean; resultCurrent?: () => boolean }
type ExchangeResult<T> = { value?: T; status?: number; next: Phase; outcome?: Readback; result: string; retryAt?: number; recorded?: true }
type Fixtures = {
  now?: () => number
  wire?: (stage: WriteStage, request: Request) => Request
  beforeCharge?: (stage: WriteStage) => void
  beforeSync?: (stage: WriteStage) => void
  afterCharge?: (stage: WriteStage) => Promise<void>
  afterInvoke?: (stage: WriteStage) => void
  beforeResult?: (stage: WriteStage) => void
}

const stopped = { next: 'terminal', result: 'STOPPED' } as const
const timeoutMs = 2_000
const syntheticCredential = /^fixture-reattempt-[a-z0-9-]{1,64}$/u

// This composition accepts only an injected fixture. It has no default network transport.
export class SyntheticWriteGuard {
  constructor(private storage: DurableObjectStorage, private tenant: string | undefined, private audience: string,
    private intercept: (request: Request, stage: WriteStage) => Promise<Response>, private fixtures: Fixtures = {}) {}

  private get sql() { return this.storage.sql }
  private now() { return this.fixtures.now?.() ?? Date.now() }

  async activate(input: unknown, approvalDigest: string, credential: string) {
    const parsed = syntheticWriteGrant.safeParse(input)
    if (!parsed.success || parsed.data.tenant !== this.tenant || parsed.data.audience !== this.audience ||
        !syntheticCredential.test(credential)) return false
    const grant = parsed.data
    const canonical = JSON.stringify(grant)
    const request = approvedReattempt(grant)
    const now = this.now()
    if (!request.ok || now < grant.issuedAt || now >= grant.expiresAt ||
        await writeDigest(canonical) !== approvalDigest || await writeDigest(credential) !== grant.credentialFingerprint ||
        new TextEncoder().encode(request.value.body).length !== grant.bodyBytes ||
        await writeDigest(request.value.body) !== grant.bodyHash) return false

    return this.storage.transactionSync(() => {
      const current = this.now()
      if (current < now || current >= grant.expiresAt) return false
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS synthetic_write_run (
          id INTEGER PRIMARY KEY CHECK(id=1), grant TEXT NOT NULL, phase TEXT NOT NULL, clock INTEGER NOT NULL, outcome TEXT,
          proposal TEXT, conversation TEXT
        );
        CREATE TABLE IF NOT EXISTS synthetic_write_starts (
          ordinal INTEGER PRIMARY KEY CHECK(ordinal BETWEEN 1 AND 8),
          stage TEXT NOT NULL, fence INTEGER, invoked INTEGER, status INTEGER, result TEXT
        );
        CREATE UNIQUE INDEX IF NOT EXISTS synthetic_write_one_stage ON synthetic_write_starts(stage) WHERE stage <> 'readback';
      `)
      this.sql.exec("INSERT OR IGNORE INTO synthetic_write_run(id,grant,phase,clock) VALUES (1, ?, 'admission', ?)", canonical, current)
      return this.run()?.grant === canonical
    })
  }

  private run() {
    const exists = this.sql.exec("SELECT 1 FROM sqlite_schema WHERE name='synthetic_write_run'").toArray().length
    return exists ? this.sql.exec<Run>('SELECT grant,phase,clock,outcome,proposal,conversation FROM synthetic_write_run WHERE id=1').toArray()[0] : undefined
  }

  private grant() {
    const run = this.run()
    const grant = run && syntheticWriteGrant.parse(JSON.parse(run.grant))
    return grant && grant.tenant === this.tenant && grant.audience === this.audience ? grant : undefined
  }

  inspect() {
    const run = this.run()
    return { phase: run?.phase ?? null, outcome: run?.outcome ?? null,
      starts: run ? this.sql.exec<Start>('SELECT ordinal,stage,invoked,status,result FROM synthetic_write_starts ORDER BY ordinal').toArray() : [] }
  }

  matches(request: PreparedMutation) {
    const grant = this.grant()
    const expected = grant && approvedReattempt(grant)
    return !!expected?.ok && request.kind === 'reattempt' && request.awb === expected.value.awb &&
      request.path === expected.value.path && request.method === expected.value.method &&
      request.contentType === expected.value.contentType && request.body === expected.value.body
  }

  pair() {
    const grant = this.grant()
    return grant && { id: grant.commandId, key: grant.idempotencyKey }
  }

  confirm(request: PreparedMutation, commandId: string, key: string, conversation: string, proposal: string) {
    const run = this.run()
    const pair = this.pair()
    if (!run || !pair || run.phase !== 'confirmation' || commandId !== pair.id || key !== pair.key ||
        !this.matches(request) || !this.currentWindow(run, this.now())) return false
    this.sql.exec('UPDATE synthetic_write_run SET proposal=?,conversation=? WHERE id=1', proposal, conversation)
    this.setPhase('preflight')
    return true
  }

  closeBeforePost() {
    // A committed STOP/takeover fences ordinary egress but allows reconciliation of
    // a possibly started write. A pending POST charge still faces its final gate.
    const phase = this.run()?.phase
    if (phase && phase !== 'readback' && phase !== 'terminal' &&
        (phase !== 'post' || !this.inspect().starts.some((start) => start.stage === 'post'))) this.setPhase('terminal')
  }

  interruptedPost() {
    const run = this.run()
    if (run?.phase !== 'post') return
    const charged = this.sql.exec("SELECT 1 FROM synthetic_write_starts WHERE stage='post' AND result IS NULL").toArray().length
    if (charged) this.setPhase('readback')
  }

  private open(run: Run, now: number) {
    const grant: SyntheticWriteGrant = JSON.parse(run.grant)
    return grant.tenant === this.tenant && grant.audience === this.audience &&
      now >= run.clock && now >= grant.issuedAt && now < grant.expiresAt
  }

  private currentWindow(run: Run, now: number) {
    if (this.open(run, now)) return true
    if (run.phase !== 'terminal') this.setPhase('terminal')
    return false
  }

  private setPhase(phase: Phase, outcome?: Readback) {
    this.sql.exec('UPDATE synthetic_write_run SET phase=?,clock=MAX(clock,?),outcome=? WHERE id=1', phase, this.now(), outcome ?? null)
  }

  private journalBound(stage: WriteStage, gate: Gate, afterClaim: boolean) {
    if (stage !== 'preflight' && stage !== 'post' && stage !== 'readback') return true
    const run = this.run()
    const grant = this.grant()
    if (!grant || !run?.proposal || !run.conversation || gate.fence === undefined) return false
    const row = this.sql.exec<{ status: string; attempts: number; current: number; reconcile_until: number | null; baseline: string | null }>(`
      SELECT m.status,m.attempts,m.reconcile_until,m.baseline,
        (c.version=m.workflow_version AND c.workflow='COMMITTING' AND s.contact='ALLOWED' AND p.expires_at>?) AS current
      FROM mutation_commands m JOIN action_proposals p ON p.id=m.proposal_id
      JOIN conversations c ON c.id=m.conversation_id JOIN shipments s ON s.awb=m.awb
      WHERE m.id=? AND m.kind='reattempt' AND m.awb=? AND m.fence=? AND m.conversation_id=? AND m.proposal_id=?
        AND p.status='CONSUMED' AND m.authorized_version=p.revision+1 AND m.next_at>?`, this.now(), grant.commandId,
    grant.awb, gate.fence, run.conversation, run.proposal, this.now()).toArray()[0]
    if (!row) return false
    if (stage === 'readback') return row.attempts === 1 && !!row.baseline && this.now() < (row.reconcile_until ?? 0) &&
      ['RESPONSE_UNVERIFIED', 'WRITE_UNCERTAIN'].includes(row.status)
    return row.current === 1 && (stage === 'post' && afterClaim
      ? row.status === 'DISPATCHING' && row.attempts === 1 : row.status === 'READY' && row.attempts === 0)
  }

  async shipment(stage: ShipmentStage, awb: string, credential: string, gate: Gate) {
    const grant = this.grant()
    const request = grant && approvedReattempt(grant)
    if (!request?.ok || awb !== grant?.awb) return
    return (await this.exchange(stage, this.getRequest(credential, readUrl({ operation: 'shipment', awb })), credential, gate,
      async (response, signal) => {
        const data = await this.shipmentData(response, signal)
        return data && eligible(request.value, data, this.now())
          ? { value: data, next: stage === 'admission' ? 'ndr' : stage === 'proposal' ? 'confirmation' : 'post', result: 'MATCHED' }
          : stopped
      })).value
  }

  async ndr(awb: string, credential: string, gate: Gate) {
    if (awb !== this.grant()?.awb) return
    return (await this.exchange('ndr', this.getRequest(credential, readUrl({ operation: 'ndr', status: 'open', page: 1, awb })),
      credential, gate, async (response, signal) => {
        if (!response.ok) return stopped
        const parsed = responseSchemas.ndr.safeParse(await boundedJson(response, signal))
        const ndr = parsed.success && parsed.data.data.length === 1 && parsed.data.next_page === null ? parsed.data.data[0] : undefined
        return ndr?.awb === awb ? { value: ndr, next: 'proposal', result: 'MATCHED' } : stopped
      })).value
  }

  async post(request: PreparedMutation, commandId: string, key: string, credential: string, gate: Gate) {
    const pair = this.pair()
    if (!gate.claim || !this.matches(request) || commandId !== pair?.id || key !== pair.key) return { kind: 'not_dispatched' as const }
    const outbound = new Request(new URL(request.path, tmsOrigin), {
      method: 'POST', redirect: 'manual', body: request.body,
      headers: { Authorization: 'Bearer ' + credential, 'Content-Type': request.contentType, 'Idempotency-Key': key },
    })
    const result = await this.exchange('post', outbound, credential, gate, (response) => ({
      next: 'readback', result: response.ok ? 'RESPONSE_UNVERIFIED' : 'UNCERTAIN',
    }))
    if (result.status !== undefined) return classifyMutation({ kind: 'response', status: result.status })
    return result.result === 'STOPPED' ? { kind: 'not_dispatched' as const } : { kind: 'write_uncertain' as const }
  }

  async readback(request: PreparedMutation, commandId: string, key: string, credential: string, gate: Gate,
    record: (outcome: Readback) => void): Promise<Readback | 'STOPPED' | { retryAt: number } | undefined> {
    const pair = this.pair()
    if (!this.matches(request) || commandId !== pair?.id || key !== pair.key) return 'CONFLICT'
    const result = await this.exchange('readback', this.getRequest(credential, readUrl({ operation: 'shipment', awb: request.awb })),
      credential, gate, async (response, signal) => {
        if (response.status === 429 || response.status === 408 || response.status >= 500) {
          return { next: 'readback', outcome: 'READ_UNAVAILABLE', result: 'UNAVAILABLE' }
        }
        const data = await this.shipmentData(response, signal)
        if (!data || data.awb !== request.awb) return { ...stopped, outcome: 'CONFLICT' }
        if (effectMatches(request, data)) return { next: 'terminal', outcome: 'OBSERVED', result: 'MATCHED' }
        if (eligible(request, data, this.now())) return { next: 'readback', outcome: 'ABSENT', result: 'NOT_YET_VISIBLE' }
        return { ...stopped, outcome: 'CONFLICT' }
      }, record)
    if (result.recorded) return
    return result.retryAt === undefined ? result.outcome ?? (result.next === 'terminal' ? 'STOPPED' : 'READ_UNAVAILABLE') :
      { retryAt: result.retryAt }
  }

  private async shipmentData(response: Response, signal: AbortSignal): Promise<ReadResponses['shipment'] | undefined> {
    if (!response.ok) return
    const data = responseSchemas.shipment.safeParse(await boundedJson(response, signal))
    return data.success ? data.data : undefined
  }

  private getRequest(credential: string, url: URL) {
    return new Request(url, { redirect: 'manual', headers: { Authorization: 'Bearer ' + credential, Accept: 'application/json' } })
  }

  private async wireMatches(expected: Request, actual: Request) {
    if (expected.method !== actual.method || expected.url !== actual.url || actual.redirect !== 'manual' ||
        [...expected.headers].length !== [...actual.headers].length ||
        [...expected.headers].some(([name, value]) => actual.headers.get(name) !== value)) return false
    if (expected.method === 'GET') return actual.body === null
    // Avoid consuming the exact immutable request on the normal path.
    return actual === expected || await actual.clone().text() === await expected.clone().text()
  }

  private claim(stage: WriteStage, gate: Gate) {
    return this.storage.transactionSync(() => {
      const run = this.run()
      const now = this.now()
      if (!run || !this.currentWindow(run, now) || run.phase !== stage || now >= gate.deadline || !gate.current() ||
          !this.journalBound(stage, gate, false)) return
      const starts = this.inspect().starts
      const last = starts.at(-1)
      if (starts.length >= 8 || (last?.result === null && last.stage !== 'post') ||
          (stage !== 'readback' && starts.some((start) => start.stage === stage))) return
      if (stage === 'readback' && (starts.filter((start) => start.stage === 'readback').length >= 3 ||
          !starts.some((start) => start.stage === 'post'))) return
      this.fixtures.beforeCharge?.(stage)
      const rate = sqliteRateBudget(this.storage, defaultLimit)
      const reservation = rate.reserve()
      if (!reservation.allowed) return { retryAt: reservation.retryAt }
      if (!reservation.consume()) return
      if (gate.claim && !gate.claim()) throw new Error('Dispatch claim rejected')
      if (stage === 'post' && !this.journalBound(stage, gate, true)) throw new Error('Missing durable dispatch claim')
      const ordinal = starts.length + 1
      this.sql.exec('INSERT INTO synthetic_write_starts(ordinal,stage,fence) VALUES (?,?,?)', ordinal, stage, gate.fence ?? null)
      this.sql.exec('UPDATE synthetic_write_run SET clock=? WHERE id=1', now)
      return { ordinal, now, rate }
    })
  }

  private complete<T>(ordinal: number, stage: WriteStage, gate: Gate, result: ExchangeResult<T>, record?: (outcome: Readback) => void) {
    return this.storage.transactionSync(() => {
      const current = this.run()
      const grant: SyntheticWriteGrant | undefined = current && JSON.parse(current.grant)
      if (gate.fence !== undefined && (!grant || !this.sql.exec('SELECT 1 FROM mutation_commands WHERE id=? AND fence=?',
        grant.commandId, gate.fence).toArray().length)) return false
      if (!current || current.phase !== stage ||
          !this.sql.exec('UPDATE synthetic_write_starts SET status=?,result=? WHERE ordinal=? AND fence IS ? AND result IS NULL',
            result.status ?? null, result.result, ordinal, gate.fence ?? null).rowsWritten) return false
      this.fixtures.beforeResult?.(stage)
      this.setPhase(ordinal === 8 ? 'terminal' : result.next, result.outcome)
      if (record) record(result.outcome ?? 'CONFLICT')
      return true
    })
  }

  private async exchange<T>(stage: WriteStage, expected: Request, credential: string, gate: Gate,
    interpret: (response: Response, signal: AbortSignal) => ExchangeResult<T> | Promise<ExchangeResult<T>>,
    record?: (outcome: Readback) => void): Promise<ExchangeResult<T>> {
    let charge: Extract<ReturnType<SyntheticWriteGuard['claim']>, { ordinal: number }> | undefined
    let invoked = false
    let awaitingResponse = false
    let response: Response | undefined
    try {
      const grant = this.grant()
      if (!grant || !syntheticCredential.test(credential) || await writeDigest(credential) !== grant.credentialFingerprint) return stopped
      const wire = this.fixtures.wire?.(stage, expected.clone()) ?? expected
      if (!await this.wireMatches(expected, wire)) return stopped
      const claim = this.claim(stage, gate)
      if (!claim) return stopped
      if ('retryAt' in claim) return stage === 'readback' ? { ...stopped, retryAt: claim.retryAt } : stopped
      charge = claim
      this.fixtures.beforeSync?.(stage)
      await this.storage.sync()
      await this.fixtures.afterCharge?.(stage)
      const run = this.run()
      const now = this.now()
      const until = Math.min(grant.expiresAt, gate.deadline, charge.now + timeoutMs)
      const cooldown = this.sql.exec<{ until_ms: number }>('SELECT until_ms FROM tms_cooldown WHERE id=1').toArray()[0]
      if (!run || run.phase !== stage || !this.open(run, now) || now >= until ||
          now - charge.now > reservationValidityMs || (cooldown && cooldown.until_ms > now) || wire.signal.aborted ||
          !gate.current() || !this.journalBound(stage, gate, true)) {
        this.complete(charge.ordinal, stage, gate, stopped)
        return stopped
      }
      const signal = AbortSignal.timeout(until - now)
      const outbound = new Request(expected, { signal })
      const at = this.now()
      if (!this.open(run, at) || at >= until || at - charge.now > reservationValidityMs || signal.aborted) {
        this.complete(charge.ordinal, stage, gate, stopped)
        return stopped
      }
      invoked = true
      const pending = Promise.resolve(this.intercept(outbound, stage))
      // The fixture may deliberately resolve after timeout. Its body has no consumers.
      void pending.then((late) => { if (signal.aborted) void late.body?.cancel().catch(() => {}) }, () => {})
      this.fixtures.afterInvoke?.(stage)
      this.sql.exec('UPDATE synthetic_write_starts SET invoked=? WHERE ordinal=?', at, charge.ordinal)
      awaitingResponse = true
      response = await abortable(signal, () => pending)
      awaitingResponse = false
      const result = response.status >= 300 && response.status < 400 ? stopped :
        await abortable(signal, async () => interpret(response!, signal))
      if (response.status === 429 || response.status >= 500) {
        const at = this.now()
        const until = retryAfter(response.headers.get('Retry-After'), at) ?? (response.status === 429 ? at + 60_000 : undefined)
        if (until !== undefined) charge.rate.deferUntil(until)
      }
      const current = this.run()
      if (!current || !this.open(current, this.now()) || !(gate.resultCurrent ?? gate.current)()) {
        this.complete(charge.ordinal, stage, gate, stopped)
        return invoked && stage === 'post' ? { ...stopped, result: 'UNCERTAIN' } : stopped
      }
      const observed = { ...result, status: response.status }
      return this.complete(charge.ordinal, stage, gate, observed, record) ? { ...observed, recorded: record ? true : undefined } : stopped
    } catch {
      if (!charge) return stopped
      // Unknown persistence state must never issue another request. A known transport
      // failure can reconcile if the start and its failure persist successfully.
      const run = this.run()
      const retry = awaitingResponse && run && this.open(run, this.now()) && (gate.resultCurrent ?? gate.current)() &&
        (stage === 'post' || stage === 'readback')
      const result: ExchangeResult<T> = retry
        ? { next: 'readback', outcome: 'READ_UNAVAILABLE', result: 'UNCERTAIN' }
        : { ...stopped, result: invoked ? 'UNCERTAIN' : stopped.result }
      try {
        const currentRecord = retry ? record : undefined
        if (this.complete(charge.ordinal, stage, gate, result, currentRecord)) {
          return { ...result, recorded: currentRecord ? true : undefined }
        }
      } catch {
        try { this.setPhase('terminal') } catch { /* The durable charge still blocks reuse. */ }
      }
      return { ...stopped, result: invoked ? 'UNCERTAIN' : stopped.result }
    } finally {
      if (response && !response.bodyUsed) void response.body?.cancel().catch(() => {})
    }
  }
}
