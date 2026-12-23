import { TenantCoordinator } from '../../worker/tenant/coordinator'
import { encryptCredential, tenantIdentity } from '../../worker/tenant/credentials'
import { SyntheticWriteGuard, type WriteStage } from '../../worker/commands/synthetic-write'
import { approvedReattempt, type SyntheticWriteGrant } from '../../worker/commands/synthetic-write-grant'
import type { Turn } from '../../worker/conversation/contracts'
import { tmsOrigin } from '../../worker/tms/contracts'
import { openCustomerAuthorization, sealCustomerAuthorization } from '../../worker/customer/authorization'
import { customerTurn } from '../../worker/customer/contract'
import { keyFor } from '../../worker/customer/state'

type Environment = ConstructorParameters<typeof TenantCoordinator>[1] & {
  TENANTS: DurableObjectNamespace<WriteFixture>
  CONTROL: string
  WRITE_AUDIENCE: string
}
type FixtureState = { grant: SyntheticWriteGrant; mode: string; credential: string }

const noNetwork: typeof fetch = async () => { throw new Error('Unscoped fixture fetch') }
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const privateMarker = 'synthetic-unprojected-timeline-marker'

export class WriteFixture extends TenantCoordinator {
  private boundary: SyntheticWriteGuard
  private release?: () => void
  private clockShift = 0
  private clockOverride?: number
  private failOnce = true

  constructor(ctx: DurableObjectState, env: Environment) {
    const fixture: {
      intercept?: (request: Request, stage: WriteStage) => Promise<Response>
      hooks: NonNullable<ConstructorParameters<typeof SyntheticWriteGuard>[4]>
    } = { hooks: {} }
    const guard = new SyntheticWriteGuard(ctx.storage, ctx.id.name, env.WRITE_AUDIENCE,
      (request, stage) => fixture.intercept?.(request, stage) ?? Promise.reject(new Error('Fixture not initialized')), fixture.hooks)
    super(ctx, env, noNetwork, undefined, undefined, Date.now, guard)
    this.boundary = guard
    fixture.intercept = (request, stage) => this.intercept(request, stage)
    fixture.hooks.now = () => this.clockOverride ?? Date.now() + this.clockShift
    fixture.hooks.wire = (stage, request) => this.wire(stage, request)
    fixture.hooks.beforeCharge = (stage) => this.fault('claim', stage)
    fixture.hooks.beforeSync = (stage) => this.fault('sync', stage)
    fixture.hooks.afterCharge = (stage) => this.charged(stage)
    fixture.hooks.afterInvoke = (stage) => this.fault('invoked', stage)
    fixture.hooks.beforeResult = (stage) => this.fault('result', stage)
  }

  private get fixtureSql() { return this.ctx.storage.sql }
  private state() { return this.ctx.storage.kv.get<FixtureState>('write-fixture') }

  async activateWrite(grant: SyntheticWriteGrant, digest: string, credential: string, mode: string) {
    if (this.state()) return false
    const identity = await tenantIdentity(this.env.TENANT_IDENTITY_KEY, credential)
    if (identity !== this.ctx.id.name) return false
    const allowed = await this.boundary.activate(grant, digest, credential)
    if (!allowed) return false
    this.bindIdentity(identity, await encryptCredential(this.env.TENANT_ENCRYPTION_KEY, identity, credential))
    this.fixtureSql.exec('CREATE TABLE IF NOT EXISTS fixture_fetches (stage TEXT NOT NULL);')
    this.ctx.storage.kv.put('write-fixture', { grant, credential, mode })
    return true
  }

  inspectWrite() {
    const state = this.state()
    const stages = state ? this.fixtureSql.exec<{ stage: WriteStage }>('SELECT stage FROM fixture_fetches ORDER BY rowid').toArray().map((row) => row.stage) : []
    const commands = this.fixtureSql.exec<{ status: string; attempts: number; lock_released: number }>(
      'SELECT status,attempts,lock_released FROM mutation_commands ORDER BY rowid').toArray()
    return { ...this.boundary.inspect(), stages, commands, paused: !!this.release }
  }

  resumeWrite() { this.release?.() }
  shiftWriteClock(delta: number, exactExpiry?: boolean) {
    this.clockShift = delta
    this.clockOverride = exactExpiry ? this.state()?.grant.expiresAt : undefined
  }
  openWrite(awb: string) { return this.state() ? this.startRecovery(awb) : { ok: false as const, code: 'SCOPE_REQUIRED' } }

  async prepareWriteCustomer(id: string) {
    const shipment = this.getCase(id)?.awb
    if (!shipment || shipment !== this.state()?.grant.awb || !this.ctx.id.name) return null
    const session = crypto.randomUUID()
    const expiresAt = Date.now() + 60_000
    this.ctx.storage.kv.put(keyFor(id), { id: session, viewId: crypto.randomUUID(), shipment, expiresAt,
      locale: 'en', inputIds: [], offered: {} })
    return sealCustomerAuthorization(this.env.TENANT_ENCRYPTION_KEY, { tenant: this.ctx.id.name, id, session, expiresAt })
  }

  async duplicateWrite(change?: 'id' | 'key' | 'body') {
    const state = this.state()
    if (!state) return 'not_dispatched'
    const { grant, credential } = state
    const approved = approvedReattempt(grant)
    if (!approved.ok) return 'not_dispatched'
    const fence = this.fixtureSql.exec<{ fence: number }>('SELECT fence FROM mutation_commands WHERE id=?', grant.commandId).toArray()[0]?.fence
    return (await this.boundary.post({ ...approved.value, body: change === 'body' ? approved.value.body + ' ' : approved.value.body },
      change === 'id' ? crypto.randomUUID() : grant.commandId, change === 'key' ? crypto.randomUUID() : grant.idempotencyKey, credential,
      { deadline: Date.now() + 5_000, current: () => true, fence, claim: () => true })).kind
  }

  async raceReadback() { await this.alarm() }
  async expireWriteLease() {
    const grant = this.state()?.grant
    if (!grant) return
    this.fixtureSql.exec("UPDATE mutation_commands SET next_at=? WHERE id=? AND status='DISPATCHING'", Date.now() - 1, grant.commandId)
    await this.alarm()
  }

  private fault(kind: string, stage: WriteStage) {
    if (this.state()?.mode === 'fail-' + kind + '-' + stage && this.failOnce) {
      this.failOnce = false
      throw new Error('Synthetic storage interruption')
    }
    if (this.state()?.mode === 'rollback-' + stage && kind === 'result') throw new Error('Synthetic result rollback')
  }

  private async charged(stage: WriteStage) {
    const mode = this.state()?.mode
    if (mode === 'expire-' + stage) this.clockShift = 900_000
    if (mode === 'stale-reservation-' + stage) await wait(300)
    const readbacks = this.boundary.inspect().starts.filter((item) => item.stage === 'readback').length
    if (mode !== 'pause-' + stage && !(mode === 'race-eighth' && stage === 'readback' && readbacks === 3)) return
    await new Promise<void>((resolve) => { this.release = () => { this.release = undefined; resolve() } })
  }

  private wire(stage: WriteStage, request: Request) {
    const mode = this.state()?.mode
    if (!mode?.startsWith('wire-') || (mode === 'wire-page' ? stage !== 'ndr' : stage !== 'post')) return request
    const url = new URL(request.url)
    switch (mode) {
      case 'wire-endpoint': url.pathname = url.pathname.replace(/reattempt$/u, 'opt-out'); break
      case 'wire-tenant': request.headers.set('Authorization', 'Bearer fixture-reattempt-other'); return request
      case 'wire-query': url.searchParams.set('probe', 'extra'); break
      case 'wire-origin': url.hostname = 'example.invalid'; break
      case 'wire-page': url.searchParams.set('page', '2'); break
      case 'wire-awb': url.pathname = '/v1/shipments/fixture-reattempt-other/reattempt'; break
      case 'wire-redirect': return new Request(request, { redirect: 'follow' })
      case 'wire-header': request.headers.set('Cookie', 'fixture-invalid'); return request
      case 'wire-method': return new Request(url, { method: 'PUT', headers: request.headers, body: request.body, redirect: 'manual' })
      case 'wire-content-type': request.headers.set('Content-Type', 'text/plain'); return request
    }
    return new Request(url, { method: request.method, headers: request.headers, body: request.body, redirect: 'manual' })
  }

  private async intercept(request: Request, stage: WriteStage) {
    const state = this.state()
    if (!state) throw new Error('Fixture not installed')
    const { grant, credential, mode } = state
    const url = new URL(request.url)
    const expected = approvedReattempt(grant)
    const exact = stage === 'ndr' ? '/v1/ndr?status=open&page=1&per_page=50&awb=' + grant.awb :
      '/v1/shipments/' + grant.awb + (stage === 'post' ? '/reattempt' : '')
    if (!expected.ok || url.origin !== tmsOrigin || url.pathname + url.search !== exact ||
        request.headers.get('Authorization') !== 'Bearer ' + credential || request.redirect !== 'manual' ||
        request.method !== (stage === 'post' ? 'POST' : 'GET')) throw new Error('Unexpected guarded wire request')
    this.fixtureSql.exec('INSERT INTO fixture_fetches VALUES (?)', stage)
    if (stage === 'post') {
      if (request.headers.get('Idempotency-Key') !== grant.idempotencyKey ||
          request.headers.get('Content-Type') !== 'application/json' || await request.text() !== expected.value.body) {
        throw new Error('Unexpected guarded wire body')
      }
      if (mode.startsWith('redirect-')) return new Response(null, { status: 307,
        headers: { Location: mode === 'redirect-same' ? tmsOrigin + '/alternate' : 'https://example.invalid/alternate' } })
      if (mode === 'post-429') return new Response(null, { status: 429, headers: { 'Retry-After': '1' } })
      if (mode === 'post-network') throw new Error('Synthetic network loss')
      if (mode === 'post-timeout') await wait(2_350)
      if (mode === 'pause-post-response') await new Promise<void>((resolve) => {
        this.release = () => { this.release = undefined; resolve() }
      })
      return Response.json({ private: privateMarker, receipt: grant.idempotencyKey })
    }
    if (stage === 'ndr') {
      const row = { awb: mode === 'ndr-foreign' ? 'fixture-reattempt-other' : grant.awb,
        ndr_id: 'synthetic-open-event', reason_code: 'CUSTOMER_NOT_REACHABLE' }
      const data = mode === 'ndr-duplicate' ? [row, row] : mode === 'ndr-conflict'
        ? [row, { ...row, reason_code: 'ADDRESS_ISSUE' }] : [row]
      return Response.json({ data, next_page: mode === 'ndr-page' ? 2 : null })
    }
    const readbacks = this.fixtureSql.exec<{ n: number }>("SELECT COUNT(*) n FROM fixture_fetches WHERE stage='readback'").one().n
    if (stage === 'readback' && mode === 'readback-500' && readbacks === 1) return new Response(null, { status: 500 })
    if (stage === 'readback' && mode === 'readback-late' && readbacks === 1) {
      await wait(3_150)
      return Response.json({ awb: grant.awb, status: 'DELIVERED', timeline: [] })
    }
    const delayed = mode === 'delayed' || mode === 'race-eighth'
    const posted = this.fixtureSql.exec("SELECT 1 FROM fixture_fetches WHERE stage='post'").toArray().length > 0
    const match = stage === 'readback' && posted && (!delayed || readbacks >= 3) && mode !== 'never-visible'
    const status = match ? 'REATTEMPT_SCHEDULED' : mode === 'ineligible-' + stage ? 'DELIVERED' : 'NDR'
    const awb = mode === 'foreign-' + stage ? 'fixture-reattempt-other' : mode === 'missing-' + stage ? undefined : grant.awb
    const next_attempt = match ? { date: grant.date, slot: mode === 'conflict' ? 'evening' : grant.slot } :
      mode === 'preflight-missing' && stage === 'preflight' ? undefined :
      mode === 'preflight-populated' && stage === 'preflight' ? { date: grant.date, slot: grant.slot } : null
    return Response.json({ awb, status, opted_out: mode === 'opted-' + stage, next_attempt,
      timeline: match ? [{ event: privateMarker, id: 'unknown-provider-event', idempotency_key: grant.idempotencyKey,
        private: privateMarker }] : [], private: privateMarker })
  }
}

export default {
  async fetch(request: Request, env: Environment) {
    const url = new URL(request.url)
    if (request.method !== 'POST' || url.hostname !== '127.0.0.1' || request.headers.get('Authorization') !== 'Bearer ' + env.CONTROL) {
      return new Response(null, { status: 404 })
    }
    const body = await request.json<{ name: string; grant?: SyntheticWriteGrant; digest?: string; mode?: string;
      awb?: string; id?: string; revision?: number; turn?: Turn; shift?: number; change?: 'id' | 'key' | 'body';
      cookie?: string; scope?: string; customer?: unknown; exactExpiry?: boolean }>()
    if (!/^[a-z0-9-]{1,35}$/u.test(body.name)) return new Response(null, { status: 404 })
    const credential = 'fixture-reattempt-' + body.name
    const identity = await tenantIdentity(env.TENANT_IDENTITY_KEY, credential)
    const tenant = env.TENANTS.getByName(identity)
    let reply: unknown
    switch (url.pathname) {
      case '/activate': reply = await tenant.activateWrite(body.grant!, body.digest!, credential, body.mode ?? ''); break
      case '/open': reply = await tenant.openWrite(body.awb!); break
      case '/turn': reply = await tenant.processRecoveryTurn(body.turn!); break
      case '/get': reply = await tenant.getRecovery(body.id!); break
      case '/inspect': reply = await tenant.inspectWrite(); break
      case '/customer-bootstrap': reply = await tenant.prepareWriteCustomer(body.id!); break
      case '/customer-read': case '/customer-turn': {
        const auth = await openCustomerAuthorization(env.TENANT_ENCRYPTION_KEY, body.cookie ?? '')
        const turn = customerTurn.safeParse(body.customer)
        reply = !auth ? { ok: false, code: 'UNAUTHORIZED' } : url.pathname === '/customer-read' ? await tenant.readCustomer(auth) :
          turn.success ? await tenant.turnCustomer(auth, body.scope, turn.data) : { ok: false, code: 'INVALID' }
        break
      }
      case '/resume': await tenant.resumeWrite(); reply = true; break
      case '/takeover': reply = await tenant.takeOverRecovery(body.id!, body.revision!); break
      case '/shift': await tenant.shiftWriteClock(body.shift!, body.exactExpiry); reply = true; break
      case '/second-post': reply = await tenant.duplicateWrite(body.change); break
      case '/race-readback': await tenant.raceReadback(); reply = true; break
      case '/expire-lease': await tenant.expireWriteLease(); reply = true; break
      case '/generic-read': reply = await tenant.readTms({ operation: 'shipment', awb: body.awb! }); break
      case '/legacy-replay': reply = await tenant.replayApprovedSandboxCommand(body.id!); break
      case '/synthetic-replay': reply = await tenant.authorizeReplay(body.id!); break
      default: return new Response(null, { status: 404 })
    }
    return Response.json(reply)
  },
} satisfies ExportedHandler<Environment>
