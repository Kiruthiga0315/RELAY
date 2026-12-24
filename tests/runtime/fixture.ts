import { verifyRecovery, resumeRecovery } from './conversation'
import { commandKey, policyKey, extraKey, fenceKey, nextDate, syntheticCommands, fingerprint, conversationCredential, conversationKey, type SyntheticEntry } from './commands'
import type { MutationInput } from '../../worker/tms/contracts'
import healthApp from '../../worker/app'
import { TenantCoordinator as Coordinator } from '../../worker/tenant/coordinator'
import { decryptCredential, encryptCredential, tenantIdentity, type CredentialEnvelope } from '../../worker/tenant/credentials'
import { resolveTenant, type TenantEnv } from '../../worker/tenant/identity'
import { operatorGrantMessage, type OperatorGrant } from '../../worker/commands/operator'
import { initializeSchema, schemaVersion } from '../../worker/tenant/schema'
import { sqliteRateBudget, rateLimit } from '../../worker/tms/rate-limit'
import { tmsOrigin } from '../../worker/tms/contracts'
import { openEvaluatorHandle } from '../../worker/evaluator/handle'
import { openCustomerAuthorization, sealCustomerAuthorization } from '../../worker/customer/authorization'
import { cookieName } from '../../worker/customer/contract'
import { keyFor, type Session } from '../../worker/customer/state'
import { locales, type Locale } from '../../worker/conversation/contracts'

interface TestEnv extends Omit<TenantEnv, 'TENANTS'> {
  TENANTS: DurableObjectNamespace<TenantCoordinator>
  RELAY_RUNTIME_NATIVE?: string
  TMS_MUTATIONS_ENABLED?: string
  OPS_RESOLUTION_KEY?: string
  RELAY_RUNTIME_TESTS?: string
  RELAY_RUNTIME_TOKEN?: string
  EVAL_ENABLED?: string
  CUSTOMER_ENABLED?: string
}

const credentialA = 'synthetic-relay-runtime-credential-alpha'
const credentialB = 'synthetic-relay-runtime-credential-beta'
const rateA = 'synthetic-relay-runtime-rate-alpha'
const rateB = 'synthetic-relay-runtime-rate-beta'
const rateC = 'synthetic-relay-runtime-rate-gamma'
const rateClock = 'synthetic-relay-runtime-rate-clock'

function check(condition: unknown, scenario: string): asserts condition {
  if (!condition) throw new Error(`Assertion failed: ${scenario}`)
}

async function reject(operation: () => unknown, expected: string) {
  try {
    await operation()
  } catch (error) {
    check(error instanceof Error && error.message === expected, 'sanitized negative control')
    return
  }
  throw new Error('Negative control unexpectedly succeeded')
}

// This class is exported only by the dedicated test Worker. Test methods expose
// fixed synthetic observations and never accept SQL or arbitrary object identifiers.
export class TenantCoordinator extends Coordinator {
  private upstreamCalls = 0
  private fixtureClock: { value?: number }

  constructor(ctx: DurableObjectState, env: TestEnv) {
    const clock: { value?: number } = {}
    super(ctx, env, async (input, init) => this.fakeUpstream(input, init),
      env.RELAY_RUNTIME_NATIVE === '1' ? undefined : async (input, init) => syntheticCommands(this.ctx.storage, new Request(input, init)),
      undefined, () => clock.value ?? Date.now())
    this.fixtureClock = clock
  }

  recoveryWindow(awb: string) {
    return this.sql.exec<{ admitted_at: number; deadline: number }>('SELECT admitted_at,deadline FROM recovery_windows WHERE awb=?', awb).one()
  }

  verifyExactCaseCutoff() {
    const fixed = Date.now()
    this.fixtureClock.value = fixed
    try {
      for (let i = 0; i < 24; i++) {
        for (const [label, offset] of [['before', 1], ['exact', 0], ['after', -1]] as const) {
          const awb = `cmd-cutoff-${label}-${i}`
          this.createCase(awb, awb)
          this.setRecoveryDeadline(awb, fixed + offset)
          check(this.updateWorkflow(awb, 0, 'COLLECTING').applied === (offset > 0), `case cutoff ${label}`)
        }
      }
    } finally {
      this.fixtureClock.value = undefined
    }
  }

  async prepareCustomer(awb: string, locale: Locale, expired: boolean) {
    check(this.env.CUSTOMER_ENABLED === 'true' && this.env.TMS_MUTATIONS_ENABLED !== 'true', 'synthetic customer transport')
    check(/^cmd-conv-customer-[a-z0-9-]{1,45}$/u.test(awb), 'synthetic customer shipment')
    const opened = await this.startRecovery(awb, locale)
    check(opened.ok && this.ctx.id.name, 'synthetic customer admission')
    const id = opened.conversation.id
    const prior = this.ctx.storage.kv.get<Session>(keyFor(id))
    const session = prior ?? { id: crypto.randomUUID(), viewId: crypto.randomUUID(), shipment: awb, locale, inputIds: [], offered: {},
      expiresAt: expired ? Date.now() - 1 : opened.conversation.deadline + 420_000 }
    this.ctx.storage.kv.put(keyFor(id), session)
    return sealCustomerAuthorization(this.env.TENANT_ENCRYPTION_KEY, {
      tenant: this.ctx.id.name, id, session: session.id, expiresAt: session.expiresAt,
    })
  }

  async customerFixture(id: string, action: string) {
    const current = this.getCase(id)
    check(current?.awb.startsWith('cmd-conv-customer-'), 'synthetic customer test action')
    if (action === 'takeover') await this.takeOverRecovery(id, current.version)
    if (action === 'cooldown') this.delayOutbound(3800)
    if (action === 'restart-cooldown') this.delayOutbound(8000)
    if (action === 'expire' || action === 'remind') {
      await this.setRecoveryTimer(id, current.awb, action === 'expire' ? 'expiry' : 'reminder')
      await this.alarm()
    }
    const view = await this.getRecovery(id)
    check(view.ok, 'synthetic customer fixture snapshot')
    return { ...this.recoveryEvidence(current.awb, id), command: view.conversation.command,
      deadline: view.conversation.deadline, contact: view.conversation.contact, voice: view.conversation.voice }
  }

  rejectedCredentialState() {
    const bound = this.sql.exec<{ count: number }>('SELECT count(*) AS count FROM tenant').one().count
    const recoveries = this.sql.exec<{ count: number }>('SELECT count(*) AS count FROM recovery_conversations').one().count
    return { bound, recoveries }
  }

  setRecoveryDeadline(awb: string, deadline: number) {
    this.sql.exec('UPDATE recovery_windows SET admitted_at=?,deadline=? WHERE awb=?', deadline - 420_000, deadline, awb)
  }

  observedAudit(awb: string, commandId?: string) {
    const command = this.sql.exec<{ id: string; status: string; evidence: string; lock_released: number; authorized_version: number; workflow_version: number; attempts: number; fence: number }>(
      "SELECT id,status,evidence,lock_released,authorized_version,workflow_version,attempts,fence FROM mutation_commands WHERE awb=? AND status='OBSERVED' AND (? IS NULL OR id=?)", awb, commandId ?? null, commandId ?? null,
    ).one()
    const resolutions = this.sql.exec<{ disposition: string; actor: string; evidence_ref: string }>('SELECT disposition,actor,evidence_ref FROM observed_resolutions WHERE command_id=? ORDER BY rowid', command.id).toArray()
    return { command, resolutions }
  }

  changeReviewEvidence(awb: string, conflict: boolean) {
    const state = this.ctx.storage.kv.get<Record<string, unknown>>(`provider:${awb}`)
    check(state, 'synthetic shipment exists')
    const key = `review-original:${awb}`
    if (conflict) {
      this.ctx.storage.kv.put(key, state)
      this.ctx.storage.kv.put(`provider:${awb}`, { ...state, address: { line1: 'Changed synthetic address' } })
    } else {
      this.ctx.storage.kv.put(`provider:${awb}`, this.ctx.storage.kv.get(key)!)
      this.ctx.storage.kv.delete(key)
    }
  }

  clearCooldown() { this.sql.exec('DELETE FROM tms_cooldown') }

  verifyReservationConsumption() {
    let time = Date.now() + 120_000
    const rate = sqliteRateBudget(this.ctx.storage, 30, () => time)
    const stale = rate.reserve()
    check(stale.allowed, 'stale reservation admitted')
    time += 251
    check(!stale.consume(), 'stale reservation denied at egress')
    const fresh = rate.reserve()
    check(fresh.allowed && fresh.consume() && !fresh.consume(), 'one-use fresh reservation')
    const held = rate.reserve()
    check(held.allowed, 'reservation before cooldown')
    rate.deferUntil(time + 500)
    check(!held.consume(), 'cooldown revoked unused reservation')
  }

  verifyV5Rollback() {
    const before = this.sql.exec<{ version: number }>('SELECT version FROM schema_version').one().version
    try {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec('DROP TABLE recovery_windows')
        this.sql.exec('UPDATE schema_version SET version=4 WHERE id=1')
        initializeSchema(this.ctx.storage)
      })
      throw new Error('Negative control unexpectedly succeeded')
    } catch (error) {
      check(error instanceof Error && /duplicate column|already exists/i.test(error.message), 'v5 migration rollback')
    }
    check(this.sql.exec<{ version: number }>('SELECT version FROM schema_version').one().version === before, 'v5 version restored')
    this.sql.exec('SELECT awb FROM recovery_windows').toArray()
  }

  private get sql() {
    return this.ctx.storage.sql
  }

  private async fakeUpstream(input: RequestInfo | URL, init?: RequestInit) {
    const request = new Request(input, init)
    const url = new URL(request.url)
    if ([commandKey, policyKey, extraKey, fenceKey].some((credential) => request.headers.get('Authorization') === `Bearer ${credential}`) ||
        conversationCredential(request.headers.get('Authorization'))) {
      return syntheticCommands(this.ctx.storage, request)
    }
    const expected = [rateA, rateB, rateC].map((credential) => `Bearer ${credential}`)
    check(url.origin === tmsOrigin && request.method === 'GET' &&
      request.redirect === 'manual' && expected.includes(request.headers.get('Authorization') ?? ''),
    'synthetic outbound boundary')
    this.upstreamCalls += 1
    if (url.pathname === '/v1/pincodes/222222' && this.upstreamCalls === 1) {
      return new Response(null, { status: 503 })
    }
    if (url.pathname === '/v1/pincodes/333333') {
      return new Response(null, { status: 429, headers: { 'Retry-After': '120' } })
    }
    return Response.json({ valid: true, serviceable: true })
  }

  recoveryEvidence(awb: string, id: string) {
    const state = this.ctx.storage.kv.get<Record<string, unknown>>(`provider:${awb}`)
    const turns = this.sql.exec<{ message_id: string; reply: string | null }>(
      "SELECT message_id,reply FROM recovery_turns WHERE conversation_id=? AND message_id LIKE '@%' ORDER BY message_id", id,
    ).toArray()
    return { reads: this.ctx.storage.kv.get<number>(`reads:${awb}`) ?? 0,
      ndrReads: this.ctx.storage.kv.get<number>(`ndr-reads:${awb}`) ?? 0,
      pinReads: this.ctx.storage.kv.get<number>('conversation-pin-reads') ?? 0,
      posts: this.commandHistory(awb).map(({ path, digest }) => ({ path, digest })), state: state?.status ?? null, turns }
  }

  voiceConsentEvidence(id: string) {
    return this.sql.exec<{ message_id: string; reply: string; proposal_id: string | null; created_at: number }>(`
      SELECT message_id,reply,proposal_id,created_at FROM recovery_turns
      WHERE conversation_id=? AND reply IN ('voiceAllowedText','voiceAllowedChoice','voiceSuppressedText','voiceSuppressedChoice')
      ORDER BY rowid
    `, id).toArray()
  }

  async setRecoveryTimer(id: string, awb: string, purpose: 'reminder' | 'expiry', delay = 0) {
    check(awb.startsWith('cmd-conv-'), 'synthetic recovery timer')
    const now = Date.now()
    if (purpose === 'expiry') {
      this.setRecoveryDeadline(awb, now)
      this.sql.exec('UPDATE recovery_conversations SET close_at=? WHERE id=? AND awb=?', now, id, awb)
    } else {
      this.sql.exec('UPDATE recovery_conversations SET reminder_at=? WHERE id=? AND awb=?', now + delay, id, awb)
      if (delay > 0) await this.ctx.storage.setAlarm(now + delay)
    }
  }

  runRecoveryAlarm() { return this.alarm() }

  async evaluatorFixture(id: string, operation: string) {
    const local = this.getCase(id)
    check(local?.awb.startsWith('cmd-conv-eval-'), 'isolated evaluator fixture')
    if (operation === 'takeover') await this.takeOverRecovery(id, local.version)
    if (operation === 'expire' || operation === 'remind') {
      await this.setRecoveryTimer(id, local.awb, operation === 'expire' ? 'expiry' : 'reminder')
      if (operation === 'expire') {
        this.sql.exec("UPDATE mutation_commands SET next_at=? WHERE conversation_id=? AND status='READY'", Date.now(), id)
      }
      await this.alarm()
    }
    if (operation === 'cooldown') this.delayOutbound(3900)
    if (operation === 'long-cooldown') this.delayOutbound(9000)
    if (operation === 'interrupt') {
      const key = `evaluator:v1:${id}`
      const state = this.ctx.storage.kv.get<object>(key)
      check(state, 'evaluator fixture session available')
      this.ctx.storage.kv.put(key, { ...state, interrupted: 'synthetic-incomplete-turn' })
    }
    if (operation === 'hidden-proposal') {
      const read = await this.getRecovery(id)
      check(read.ok, 'evaluator fixture turn available')
      const result = await this.processRecoveryTurn({
        id, messageId: crypto.randomUUID(), expectedRevision: read.conversation.revision,
        input: { kind: 'text', text: `Please deliver ${nextDate()} morning` },
      })
      check(result.ok && result.conversation.proposal?.kind === 'reattempt', 'unexposed proposal created through shared path')
    }
    const result = await this.getRecovery(id)
    check(result.ok, 'evaluator fixture snapshot available')
    const { deadline, workflow, contact, voice, ownership, command, proposal, revision, optOut } = result.conversation
    return { deadline, workflow, contact, voice, ownership, command, proposal, revision, optOut,
      ...this.recoveryEvidence(local.awb, id) }
  }

  verifyV6Rollback() {
    const rollback = new Error('Restore the pre-test schema')
    try {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec('DROP TABLE recovery_turns')
        this.sql.exec('DROP TABLE recovery_conversations')
        this.sql.exec('CREATE TABLE recovery_turns (collision INTEGER)')
        this.sql.exec('UPDATE schema_version SET version=5 WHERE id=1')
        let collided = false
        try { initializeSchema(this.ctx.storage) }
        catch (error) { collided = error instanceof Error && /already exists/i.test(error.message) }
        check(collided, 'v6 injected late collision')
        this.sql.exec('SELECT collision FROM recovery_turns').toArray()
        let rolledBack = false
        try { this.sql.exec('SELECT id FROM recovery_conversations') }
        catch (error) { rolledBack = error instanceof Error && /no such table/i.test(error.message) }
        check(this.sql.exec<{version: number}>('SELECT version FROM schema_version').one().version === 5 && rolledBack,
          'failed v6 left the populated prior schema unchanged')
        throw rollback
      })
    } catch (error) {
      if (error !== rollback) throw error
    }
    this.sql.exec('SELECT id FROM recovery_conversations').toArray()
    this.sql.exec('SELECT message_id FROM recovery_turns').toArray()
    check(this.sql.exec<{version: number}>('SELECT version FROM schema_version').one().version === 6, 'v6 schema preserved')
  }

  commandHistory(awb: string) {
    return this.ctx.storage.kv.get<SyntheticEntry[]>(`history:${awb}`) ?? []
  }

  syntheticOptOut(awb: string) {
    return this.ctx.storage.kv.get<{ opted_out?: boolean }>(`provider:${awb}`)?.opted_out === true
  }

  publishDelayedReattempt(awb: string, date: string) {
    const prior = this.commandHistory(awb)
    check(prior.length === 1, 'only the initial attempt provides delayed evidence')
    this.ctx.storage.kv.put(`provider:${awb}`, {
      awb, status: 'REATTEMPT_SCHEDULED', payment_mode: 'cod', opted_out: false,
      next_attempt: { date, slot: 'morning' },
      timeline: [{ id: 'delayed-receipt', idempotency_key: prior[0].key }],
    })
  }

  async expireDispatch(id: string) {
    const end = Date.now() + 5000
    while (this.commandStatus(id)?.status !== 'DISPATCHING' && Date.now() < end) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    this.sql.exec("UPDATE mutation_commands SET next_at=? WHERE id=? AND status='DISPATCHING'", Date.now(), id)
    check(this.commandStatus(id)?.status === 'DISPATCHING' &&
      (this.commandStatus(id)?.nextAt ?? Infinity) <= Date.now(), 'expired actively dispatching lease')
  }

  async interruptSnapshot(id: string) {
    const end = Date.now() + 5000
    while (Date.now() < end) {
      const history = this.commandHistory('cmd-abrupt')
      if (history.length === 1 && this.commandStatus(id)?.status === 'DISPATCHING') {
        return { id, digest: await this.persistedDigest(id), history }
      }
      await new Promise((resolve) => setTimeout(resolve, 15))
    }
    throw new Error('Assertion failed: active provider request was not observed')
  }

  async simulateInterrupted(id: string) {
    const row = this.sql.exec<{ envelope: string; awb: string; status: string; baseline: string | null }>(
      'SELECT envelope,awb,status,baseline FROM mutation_commands WHERE id=?', id,
    ).one()
    check(row.baseline && row.status === 'VERIFIED', 'restart seed contains dispatched command')
    const digest = await fingerprint(row.envelope)
    this.sql.exec("UPDATE mutation_commands SET status='DISPATCHING',next_at=? WHERE id=?", Date.now() + 6_000, id)
    await this.ctx.storage.setAlarm(Date.now() + 6_000)
    return { digest, awb: row.awb, history: this.commandHistory(row.awb) }
  }

  async persistedDigest(id: string) {
    return fingerprint(this.sql.exec<{ envelope: string }>('SELECT envelope FROM mutation_commands WHERE id=?', id).one().envelope)
  }

  verifyV3Rollback() {
    const before = this.sql.exec<{ version: number }>('SELECT version FROM schema_version').one().version
    try {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec('DROP TABLE tms_quarantine')
        this.sql.exec('DROP TABLE tms_ndr_identity')
        this.sql.exec('UPDATE schema_version SET version=2 WHERE id=1')
        initializeSchema(this.ctx.storage)
      })
      throw new Error('Negative control unexpectedly succeeded')
    } catch (error) {
      check(error instanceof Error && /optout_intents.*already exists/.test(error.message), 'v3 migration rollback')
    }
    check(this.sql.exec<{ version: number }>('SELECT version FROM schema_version').one().version === before,
      'v3 version restored')
    this.sql.exec('SELECT awb FROM tms_quarantine')
  }

  alterProposal(id: string, mode: 'expire' | 'tamper') {
    if (mode === 'expire') this.sql.exec('UPDATE action_proposals SET expires_at=0 WHERE id=?', id)
    if (mode === 'tamper') this.sql.exec("UPDATE action_proposals SET envelope='{}' WHERE id=?", id)
  }

  async editEncryptedProposal(id: string, secret: string | undefined, tenant: string, change: 'stale-pin' | 'other-pin' | 'body') {
    const { envelope } = this.sql.exec<{ envelope: string }>('SELECT envelope FROM action_proposals WHERE id=?', id).one()
    const purpose = `relay:proposal:${id}`
    const data = JSON.parse(await decryptCredential(secret, tenant, JSON.parse(envelope), purpose))
    if (change === 'stale-pin') data.pin.at = 1
    if (change === 'other-pin') data.pin.value = '999999'
    if (change === 'body') data.request.body = JSON.stringify({ ...JSON.parse(data.request.body), note: 'Different' })
    const sealed = await encryptCredential(secret, tenant, JSON.stringify(data), purpose)
    this.sql.exec('UPDATE action_proposals SET envelope=? WHERE id=?', JSON.stringify(sealed), id)
  }

  delayOutbound(ms: number) {
    sqliteRateBudget(this.ctx.storage, 27).deferUntil(Date.now() + ms)
  }

  async exerciseDeferredReadBack(id: string, expired: boolean) {
    this.sql.exec('UPDATE tms_cooldown SET until_ms=0 WHERE id=1')
    this.delayOutbound(20_000)
    this.sql.exec(`UPDATE mutation_commands SET status='WRITE_UNCERTAIN',checks=0,next_at=?,
      created_at=CASE WHEN ? THEN 0 ELSE created_at END,
      reconcile_until=CASE WHEN ? THEN 0 ELSE reconcile_until END WHERE id=?`, Date.now(), Number(expired), Number(expired), id)
    await this.alarm()
    const readBack = () => this.sql.exec<{ checks: number; status: string; next_at: number | null }>(
      'SELECT checks,status,next_at FROM mutation_commands WHERE id=?', id,
    ).one()
    if (expired) {
      const row = readBack()
      check(row.checks === 0 && row.status === 'NEEDS_HUMAN' && row.next_at === null, 'cooldown cannot extend recovery past deadline')
    } else {
      for (let wake = 0; wake < 3; wake++) {
        const row = readBack()
        check(row.checks === 0 && row.status === 'WRITE_UNCERTAIN' && row.next_at !== null, 'quota deferral preserved the verification budget')
        this.sql.exec('UPDATE mutation_commands SET next_at=? WHERE id=?', Date.now(), id)
        await this.alarm()
      }
    }
    this.sql.exec('UPDATE tms_cooldown SET until_ms=0 WHERE id=1')
    if (!expired) {
      this.sql.exec('UPDATE mutation_commands SET next_at=? WHERE id=?', Date.now(), id)
      await this.alarm()
      check(readBack().status === 'VERIFIED', 'read-back resumes after quota deferrals')
    }
  }

  tamperCommand(id: string) {
    this.sql.exec("UPDATE mutation_commands SET envelope='{}' WHERE id=?", id)
  }

  assertEncryptedJournal() {
    const rows = this.sql.exec<{ envelope: string }>(
      'SELECT envelope FROM action_proposals UNION ALL SELECT envelope FROM mutation_commands',
    ).toArray()
    check(rows.length > 0 && rows.every(({ envelope }) => {
      const value = JSON.parse(envelope)
      return value.version === 1 && typeof value.ciphertext === 'string' && !envelope.includes('SYNTHETIC-PRIVATE-ADDRESS') && !envelope.includes('Synthetic shared body') &&
        !envelope.includes(commandKey) && !envelope.includes(policyKey)
    }), 'journal contains only encrypted payloads')
  }

  rateEvidence() {
    const { total } = this.sql.exec<{ total: number }>('SELECT COUNT(*) AS total FROM tms_attempts').one()
    const cooldown = this.sql.exec<{ until_ms: number }>('SELECT until_ms FROM tms_cooldown WHERE id = 1').toArray()[0]?.until_ms
    return { total, cooldown, calls: this.upstreamCalls }
  }

  verifyRateWindowAndMigrationFailure() {
    let clock = 123_456
    const budget = sqliteRateBudget(this.ctx.storage, 30, () => clock)
    for (let i = 0; i < 30; i++) check(budget.reserve().allowed, 'rolling-window reservation')
    const denied = budget.reserve()
    check(!denied.allowed && denied.retryAt === clock + 60_001, 'conservative retry timestamp')
    clock += 60_000
    check(!budget.reserve().allowed, 'inclusive rolling-minute bound')
    clock += 1
    check(budget.reserve().allowed && this.rateEvidence().total === 1, 'expired reservations cleaned')
    try {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec('DROP TABLE tms_attempts')
        this.sql.exec('UPDATE schema_version SET version = 1 WHERE id = 1')
        // tms_cooldown still exists, so the upgrade fails after creating prior DDL.
        initializeSchema(this.ctx.storage)
      })
      throw new Error('Negative control unexpectedly succeeded')
    } catch (error) {
      check(error instanceof Error && /tms_cooldown.*already exists/.test(error.message), 'migration collision')
    }
    check(this.sql.exec<{ version: number }>('SELECT version FROM schema_version').one().version === schemaVersion &&
      this.rateEvidence().total === 1, 'migration rollback preserved version and rows')
  }

  async rejectCredentialChanges(secret: string | undefined, identity: string) {
    const { credential_envelope: original } = this.sql.exec<{ credential_envelope: string }>(
      'SELECT credential_envelope FROM tenant WHERE id = 1',
    ).one()
    const request = { operation: 'pincode', pincode: '111111' } as const
    const originalEnvelope = JSON.parse(original) as CredentialEnvelope
    const tampered = { ...originalEnvelope, ciphertext: (originalEnvelope.ciphertext[0] === '0' ? '1' : '0') + originalEnvelope.ciphertext.slice(1) }
    const wrongTenant = await encryptCredential(secret, 'different-context', rateC)
    const wrongIdentity = await encryptCredential(secret, identity, rateA)
    const before = this.rateEvidence()
    try {
      for (const envelope of [tampered, wrongTenant, wrongIdentity]) {
        this.sql.exec('UPDATE tenant SET credential_envelope = ? WHERE id = 1', JSON.stringify(envelope))
        const result = await this.readTms(request)
        check(!result.ok && (result.code === 'CONFIGURATION_ERROR' || result.code === 'AUTHENTICATION_FAILED'),
          'credential rejected before dispatch')
      }
    } finally {
      this.sql.exec('UPDATE tenant SET credential_envelope = ? WHERE id = 1', original)
    }
    check(this.rateEvidence().total === before.total && this.rateEvidence().calls === before.calls, 'no admission or dispatch for bad envelope')
  }
  async inspect() {
    const { version } = this.sql.exec<{ version: number }>('SELECT version FROM schema_version').one()
    const jobs = this.sql.exec<{ key: string; status: string; attempts: number; due: number }>(
      'SELECT dedupe_key AS key, status, attempts, due_at AS due FROM jobs ORDER BY dedupe_key',
    ).toArray()
    const effects = this.sql.exec<{ total: number }>("SELECT COUNT(*) AS total FROM events WHERE kind = 'synthetic_completed'").one().total
    const workflowEvents = this.sql.exec<{ total: number }>("SELECT COUNT(*) AS total FROM events WHERE kind = 'workflow_updated'").one().total
    const eventVersion = this.sql.exec<{ version: number }>("SELECT version FROM events WHERE kind = 'workflow_updated'").toArray()[0]?.version ?? null
    const { total: conversations } = this.sql.exec<{ total: number }>('SELECT COUNT(*) AS total FROM conversations').one()
    const batchSizes = this.sql.exec<{ size: number }>(
      "SELECT COUNT(*) AS size FROM events WHERE kind = 'synthetic_completed' GROUP BY created_at",
    ).toArray().map(({ size }) => size)
    return { version, jobs, effects, batchSizes, workflowEvents, eventVersion, conversations, nextAlarm: await this.ctx.storage.getAlarm() }
  }

  async verifyEncryptedStorage(secret: string | undefined, identity: string) {
    const { credential_envelope: serialized } = this.sql.exec<{ credential_envelope: string }>(
      'SELECT credential_envelope FROM tenant WHERE id = 1',
    ).one()
    const envelope = JSON.parse(serialized) as CredentialEnvelope
    return {
      authenticated: await decryptCredential(secret, identity, envelope) === credentialA,
      containsPlaintext: serialized.includes(credentialA),
    }
  }

  verifySchemaAndRollback() {
    const before = this.getCase('shared-case')
    initializeSchema(this.ctx.storage)
    check(this.getCase('shared-case')?.id === before?.id, 'schema reinitialization')

    let unsupportedRejected = false
    try {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec('UPDATE schema_version SET version = 999 WHERE id = 1')
        initializeSchema(this.ctx.storage)
      })
    } catch (error) {
      unsupportedRejected = error instanceof Error && error.message === 'Unsupported tenant schema version'
    }
    check(unsupportedRejected, 'unsupported schema rejected')
    check(this.sql.exec<{ version: number }>('SELECT version FROM schema_version').one().version === schemaVersion, 'version rollback')
    let rejected = false
    try {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("INSERT INTO shipments (awb) VALUES ('rollback-awb')")
        this.sql.exec("INSERT INTO events (kind, conversation_id, created_at) VALUES ('synthetic', 'missing-case', 1)")
      })
    } catch {
      rejected = true
    }
    check(rejected, 'foreign key rejection')
    check(this.sql.exec("SELECT 1 FROM shipments WHERE awb = 'rollback-awb'").toArray().length === 0, 'transaction rollback')
  }

  async replayAlarm() {
    await this.alarm()
  }

  async simulateInterruptedLease(dedupeKey: 'exhausted' | 'interrupted' | 'effect-replay', dueAt: number) {
    const attempts = dedupeKey === 'exhausted' ? 3 : 1
    const job = await this.scheduleJob(dedupeKey, dueAt)
    this.sql.exec("UPDATE jobs SET status = 'running', attempts = ?, lease_until = ? WHERE id = ?", attempts, dueAt, job.id)
    if (dedupeKey === 'effect-replay') {
      this.sql.exec("INSERT INTO events (kind, job_id, created_at) VALUES ('synthetic_completed', ?, ?)", job.id, Date.now())
    }
  }
}

async function cryptoChecks(env: TestEnv, identity: string, other: string) {
  const secret = env.TENANT_ENCRYPTION_KEY
  const envelope = await encryptCredential(secret, identity, credentialA)
  const second = await encryptCredential(secret, identity, credentialA)
  check(await decryptCredential(secret, identity, envelope) === credentialA, 'authenticated round trip')
  check(envelope.nonce !== second.nonce && envelope.ciphertext !== second.ciphertext, 'fresh nonce')
  const altered = { ...envelope, ciphertext: (envelope.ciphertext[0] === '0' ? '1' : '0') + envelope.ciphertext.slice(1) }
  await reject(() => decryptCredential(secret, identity, altered), 'Credential authentication failed')
  await reject(() => decryptCredential(secret, other, envelope), 'Credential authentication failed')
  await reject(() => decryptCredential(env.TENANT_IDENTITY_KEY, identity, envelope), 'Credential authentication failed')
  await reject(() => encryptCredential(undefined, identity, credentialA), 'Invalid tenant key configuration')
  await reject(() => encryptCredential('bad-key', identity, credentialA), 'Invalid tenant key configuration')
}

async function prepare(env: TestEnv) {
  const identity = await tenantIdentity(env.TENANT_IDENTITY_KEY, credentialA)
  const other = await tenantIdentity(env.TENANT_IDENTITY_KEY, credentialB)
  check(identity === await tenantIdentity(env.TENANT_IDENTITY_KEY, credentialA) && identity !== other, 'tenant derivation')
  await reject(() => resolveTenant({ ...env, TENANTS: undefined }, credentialA), 'Tenant binding unavailable')
  await reject(() => resolveTenant({ ...env, TENANT_IDENTITY_KEY: undefined }, credentialA), 'Invalid tenant key configuration')
  await reject(() => resolveTenant({ ...env, TENANT_IDENTITY_KEY: 'bad-key' }, credentialA), 'Invalid tenant key configuration')
  await reject(() => resolveTenant({ ...env, TENANT_ENCRYPTION_KEY: undefined }, credentialA), 'Invalid tenant key configuration')
  await cryptoChecks(env, identity, other)

  await resolveTenant(env, credentialA)
  await resolveTenant(env, credentialB)
  const a = env.TENANTS.getByName(identity)
  const b = env.TENANTS.getByName(other)
  const aCase = await a.createCase('shared-case', 'shared-awb', 'synthetic-afternoon')
  const bCase = await b.createCase('shared-case', 'shared-awb')
  check(aCase?.appointment === 'synthetic-afternoon' && bCase?.appointment === null, 'same IDs isolated')
  await a.createCase('private-case', 'another-awb')
  check(await b.getCase('private-case') === null, 'unauthorized read')
  check(!(await b.updateWorkflow('private-case', 0, 'CONTACTED')).applied, 'unauthorized write')
  check((await a.getCase('private-case'))?.workflow === 'NEW', 'foreign write has no effect')
  const envelope = await encryptCredential(env.TENANT_ENCRYPTION_KEY, identity, credentialA)
  await reject(() => b.bindIdentity(identity, envelope), 'Tenant unavailable')
  check((await a.createCase('shared-case', 'shared-awb'))?.version === 0, 'duplicate case')
  await reject(() => a.createCase('shared-case', 'conflicting-awb'), 'Conversation identity conflict')
  await a.verifySchemaAndRollback()

  const writes = await Promise.all([
    a.updateWorkflow('shared-case', 0, 'CONTACTED'),
    a.updateWorkflow('shared-case', 0, 'COLLECTING'),
  ])
  check(writes.filter(({ applied }) => applied).length === 1, 'concurrent compare-and-set')
  check(!(await a.updateWorkflow('shared-case', 0, 'HUMAN_OWNED')).applied, 'stale version negative control')
  const updated = await a.getCase('shared-case')
  const versionEvidence = await a.inspect()
  check(updated?.version === 1 && versionEvidence.workflowEvents === 1 && versionEvidence.eventVersion === 1,
    'state and event committed together')
  check(updated.contact === 'ALLOWED', 'workflow preserves contact')
  const suppressed = await a.suppressShipment('shared-case')
  check(suppressed?.contact === 'SUPPRESSED' && suppressed.workflow === updated.workflow &&
    suppressed.appointment === updated.appointment && suppressed.voice === 'UNKNOWN', 'independent suppression')
  check((await a.createCase('follow-up', 'shared-awb'))?.contact === 'SUPPRESSED', 'new case cannot reset suppression')
  check((await b.getCase('shared-case'))?.contact === 'ALLOWED', 'suppression remains tenant-local')
  const stored = await a.verifyEncryptedStorage(env.TENANT_ENCRYPTION_KEY, identity)
  check(stored.authenticated && !stored.containsPlaintext, 'encrypted persistence')

  const due = Date.now() + 10_000
  await a.scheduleJob('late', due + 1_000)
  const first = await a.scheduleJob('first', due)
  const duplicate = await a.scheduleJob('first', due + 600)
  check(duplicate.id === first.id && duplicate.due_at === due, 'job deduplication negative control')
  for (let i = 0; i < 7; i++) await a.scheduleJob(`batch-${i}`, due)
  const cancelled = await a.scheduleJob('cancelled', due)
  check(await a.cancelJob(cancelled.id), 'job cancellation')
  await a.simulateInterruptedLease('interrupted', due + 300)
  await a.simulateInterruptedLease('effect-replay', due + 300)
  await a.simulateInterruptedLease('exhausted', due + 300)
  const inspection = await a.inspect()
  check(inspection.nextAlarm === due && inspection.jobs.length === 13, 'earliest alarm and persistent job count')
  return { due, version: inspection.version, workflow: suppressed.workflow, jobs: inspection.jobs.length }
}

async function snapshot(env: TestEnv) {
  await resolveTenant(env, credentialA)
  await resolveTenant(env, credentialB)
  const identity = await tenantIdentity(env.TENANT_IDENTITY_KEY, credentialA)
  const other = await tenantIdentity(env.TENANT_IDENTITY_KEY, credentialB)
  const a = env.TENANTS.getByName(identity)
  const b = env.TENANTS.getByName(other)
  const state = await a.getCase('shared-case')
  const followUp = await a.getCase('follow-up')
  const separate = await b.getCase('shared-case')
  const inspection = await a.inspect()
  const stored = await a.verifyEncryptedStorage(env.TENANT_ENCRYPTION_KEY, identity)
  check(stored.authenticated && !stored.containsPlaintext, 'migrated encrypted credential authenticates')
  return {
    state, followUp, separate, inspection,
  }
}

async function rateTenant(env: TestEnv, credential: string) {
  await resolveTenant(env, credential)
  const name = await tenantIdentity(env.TENANT_IDENTITY_KEY, credential)
  return { stub: env.TENANTS.getByName(name), name }
}

async function verifyRateSetup(env: TestEnv) {
  const invalid = ['31', '0', '27.5', 'NaN']
  for (const value of invalid) await reject(() => rateLimit(value), 'Invalid TMS rate configuration')
  const { stub: a } = await rateTenant(env, rateA)
  const { stub: again } = await rateTenant(env, rateA)
  const { stub: b } = await rateTenant(env, rateB)
  const { stub: c, name } = await rateTenant(env, rateC)
  const { stub: boundary } = await rateTenant(env, rateClock)
  const unbound = env.TENANTS.getByName('synthetic-unbound')
  const noKey = await unbound.readTms({ operation: 'pincode', pincode: '111111' })
  check(!noKey.ok && noKey.code === 'CONFIGURATION_ERROR' && noKey.dispatch === 'not_dispatched', 'missing stored key')
  await c.rejectCredentialChanges(env.TENANT_ENCRYPTION_KEY, name)
  await boundary.verifyRateWindowAndMigrationFailure()

  const request = { operation: 'pincode', pincode: '111111' } as const
  const concurrent = await Promise.all(Array.from({ length: 36 }, (_, index) => (index % 2 ? a : again).readTms(request)))
  check(concurrent.filter((result) => result.ok).length === 27, 'same-key concurrent limit')
  check(concurrent.filter((result) => !result.ok && result.code === 'DEFERRED').length === 9, 'oversubscription deferred')
  const aEvidence = await a.rateEvidence()
  check(aEvidence.calls === 27 && aEvidence.total === 27, 'reservation count equals dispatch count')
  const retry = await b.readTms({ operation: 'pincode', pincode: '222222' })
  const retried = await b.rateEvidence()
  check(retry.ok && retried.total === 2 && retried.calls === 2, 'retry consumes capacity')
  const limited = await b.readTms({ operation: 'pincode', pincode: '333333' })
  check(!limited.ok && limited.code === 'DEFERRED' && limited.retryAt !== undefined, 'provider cooldown applies')
  const blocked = await Promise.all([b.readTms(request), b.readTms(request)])
  check(blocked.every((result) => !result.ok && result.code === 'DEFERRED' && result.retryAt === limited.retryAt),
    'shared cooldown blocks concurrent reads')
  const bEvidence = await b.rateEvidence()
  check(bEvidence.calls === 3 && bEvidence.total === 3 && bEvidence.cooldown === limited.retryAt, 'persisted cooldown and count')
  return { a: aEvidence.total, b: bEvidence.total, cooldown: bEvidence.cooldown }
}

async function verifyRateRestart(env: TestEnv) {
  const { stub: a } = await rateTenant(env, rateA)
  const { stub: b } = await rateTenant(env, rateB)
  const request = { operation: 'pincode', pincode: '111111' } as const
  const first = await a.readTms(request)
  const second = await b.readTms(request)
  const aEvidence = await a.rateEvidence()
  const bEvidence = await b.rateEvidence()
  check(!first.ok && first.code === 'DEFERRED' && aEvidence.calls === 0 && aEvidence.total === 27, 'rate accounting survives restart')
  check(!second.ok && second.code === 'DEFERRED' && bEvidence.calls === 0 && bEvidence.total === 3 &&
    second.retryAt === bEvidence.cooldown, 'cooldown survives restart')
  return { a: aEvidence.total, b: bEvidence.total, cooldown: bEvidence.cooldown }
}

async function waitFor(stub: DurableObjectStub<TenantCoordinator>, id: string, states: string[]) {
  const end = Date.now() + 21_000
  while (Date.now() < end) {
    const status = await stub.commandStatus(id)
    if (status && states.includes(status.status)) return status
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error('Assertion failed: command did not reach expected state')
}

async function caseProposal(stub: DurableObjectStub<TenantCoordinator>, id: string, action: MutationInput) {
  await stub.createCase(id, action.awb, 'synthetic-afternoon')
  check((await stub.updateWorkflow(id, 0, 'COLLECTING')).applied, 'legal workflow transition')
  check(!(await stub.updateWorkflow(id, 1, 'VERIFIED_RESOLVED')).applied, 'illegal workflow transition')
  const proposal = await stub.proposeAction(id, 1, action)
  check(proposal.ok, 'proposal admitted')
  return proposal.binding
}

async function verifyCommands(env: TestEnv) {
  const { stub: a, name: identity } = await rateTenant(env, commandKey)
  const { stub: b } = await rateTenant(env, policyKey)
  await a.verifyV3Rollback()
  const action = (awb: string): MutationInput => ({ kind: 'reattempt', awb, body: { date: nextDate(), slot: 'afternoon', note: '' } })
  const restart = await caseProposal(a, 'restart-case', action('cmd-lost'))
  check(!(await b.confirmAction(restart)).ok, 'foreign tenant confirmation')
  check(!(await a.confirmAction({ ...restart, awb: 'cmd-foreign' })).ok, 'foreign AWB confirmation')
  check(!(await a.confirmAction({ ...restart, revision: restart.revision - 1 })).ok, 'stale confirmation')
  const conflicting = await caseProposal(a, 'competing-case', action('cmd-lost'))
  const [first, repeated, competitor] = await Promise.all([
    a.confirmAction(restart), a.confirmAction(restart), a.confirmAction(conflicting),
  ])
  check(first.ok && repeated.ok && first.commandId === repeated.commandId && !competitor.ok,
    'duplicate confirmation and shipment-wide exclusion')
  check((await a.commandStatus(first.commandId))?.attempts === 0, 'journal exists before dispatch')
  check((await waitFor(a, first.commandId, ['VERIFIED'])).evidence === 'ATTRIBUTED', 'lost response independently verified')
  const resolved = await a.getCase('restart-case')
  check(resolved?.workflow === 'VERIFIED_RESOLVED' && resolved.version > restart.revision + 1,
    'journal projection advances the conversation version')
  check(!(await a.takeOver('restart-case', restart.revision + 1)).ok,
    'a stale committing version cannot take over the resolved conversation')
  check((await a.commandHistory('cmd-lost')).length === 1, 'lost response did not cause blind replay')
  await a.editEncryptedProposal(restart.proposalId, env.TENANT_ENCRYPTION_KEY, identity, 'body')
  const conflictingBody = await a.confirmAction(restart)
  check(!conflictingBody.ok && conflictingBody.code === 'IDENTITY_CONFLICT', 'conflicting replay body rejected')

  const replay = await caseProposal(a, 'replay-case', action('cmd-replay'))
  const replayCommand = await a.confirmAction(replay)
  check(replayCommand.ok, 'replay test admitted')
  await waitFor(a, replayCommand.commandId, ['NEEDS_HUMAN'])
  const independent = await a.confirmAction(await caseProposal(a, 'independent', action('cmd-independent')))
  check(independent.ok, 'unresolved command does not block an unrelated shipment')
  await waitFor(a, independent.commandId, ['VERIFIED'])
  check((await a.authorizeReplay(replayCommand.commandId)).ok, 'explicit replay after reconciliation')
  check((await waitFor(a, replayCommand.commandId, ['VERIFIED'])).attempts === 2, 'bounded exact replay verified')
  const history = await a.commandHistory('cmd-replay')
  check(history.length === 2 && JSON.stringify(history[0]) === JSON.stringify(history[1]), 'replay key, body and path unchanged')
  check(!(await a.authorizeReplay(replayCommand.commandId)).ok, 'verified never replayed')

  const outdated = await caseProposal(b, 'outdated', action('cmd-outdated'))
  const revised = await b.proposeAction('outdated', outdated.revision, {
    kind: 'reattempt', awb: 'cmd-outdated', body: { date: nextDate(), slot: 'morning', note: 'Revised' },
  })
  check(revised.ok && !(await b.confirmAction(outdated)).ok, 'supersession invalidates exact confirmation')
  await b.alterProposal(revised.binding.proposalId, 'expire')
  check(!(await b.confirmAction(revised.binding)).ok, 'expired confirmation rejected')

  const refused = await caseProposal(b, 'refused', { kind: 'rto', awb: 'cmd-refused', body: { reason: 'Explicit refusal' } })
  check(!(await b.confirmAction(refused)).ok, 'silence and generic confirmation fail RTO')
  const rto = await b.confirmAction({ ...refused, parcelRefused: true })
  check(rto.ok, 'explicit parcel refusal authorizes RTO')
  await waitFor(b, rto.commandId, ['VERIFIED'])

  await a.createCase('isolation-shadow', 'cmd-during')
  const opted = await caseProposal(b, 'during', action('cmd-during'))
  const inFlight = await b.confirmAction(opted)
  check(inFlight.ok, 'race command admitted')
  await waitFor(b, inFlight.commandId, ['DISPATCHING'])
  const suppressed = await b.suppressShipment('during')
  check(suppressed?.contact === 'SUPPRESSED' && suppressed.appointment === 'synthetic-afternoon', 'STOP during dispatch preserved appointment')
  check((await b.takeOver('during', suppressed.version)).ok, 'human takeover during dispatch')
  check(!(await b.confirmAction({ ...opted, proposalId: 'unknown' })).ok, 'stale agent could not regain control')
  check((await waitFor(b, inFlight.commandId, ['VERIFIED'])).evidence === 'ATTRIBUTED', 'in-flight recovery persisted under takeover')
  check((await b.getCase('during'))?.workflow === 'HUMAN_OWNED', 'reconciliation did not erase human control')
  check((await a.getCase('isolation-shadow'))?.contact === 'ALLOWED', 'STOP remained tenant-local')
  await b.suppressShipment('during')
  const sameShipment = await b.createCase('follow-up-during', 'cmd-during')
  check(sameShipment?.contact === 'SUPPRESSED', 'new conversation remains suppressed')
  await b.updateWorkflow('follow-up-during', 0, 'COLLECTING')
  check(!(await b.proposeAction('follow-up-during', 1, { kind: 'rto', awb: 'cmd-during', body: { reason: 'STOP' } })).ok, 'STOP did not authorize RTO')
  const limit = Date.now() + 5000
  while (!(await b.syntheticOptOut('cmd-during')) && Date.now() < limit) {
    await new Promise((resolve) => setTimeout(resolve, 40))
  }
  check((await b.syntheticOptOut('cmd-during')), 'external synthetic opt-out synchronized')
  check((await b.commandHistory('cmd-during')).filter(({ path }) => path.endsWith('/opt-out')).length === 1, 'duplicate STOP deduplicated')
  const unavailable = await b.confirmAction(await caseProposal(b, 'unavailable', action('cmd-read-unavailable')))
  check(unavailable.ok, 'read-unavailable case admitted')
  check((await waitFor(b, unavailable.commandId, ['NEEDS_HUMAN'])).evidence === 'READ_UNAVAILABLE' &&
    (await b.commandHistory('cmd-read-unavailable')).length === 1, 'failed verification read escalated without repeating POST')

  await a.assertEncryptedJournal()
  await b.assertEncryptedJournal()
  return { id: first.commandId, ...(await a.simulateInterrupted(first.commandId)) }
}

async function verifyAdditionalPolicy(env: TestEnv) {
  const { stub, name } = await rateTenant(env, extraKey)
  const address = { line1: 'SYNTHETIC-PRIVATE-ADDRESS', landmark: 'Test Gate', city: 'Example', pincode: '123456' }
  const awb = 'cmd-address'
  await stub.createCase('address-case', awb)
  await stub.updateWorkflow('address-case', 0, 'COLLECTING')
  const action = { kind: 'address', awb, body: address } as const
  check(!(await stub.proposeAction('address-case', 1, { ...action, body: { ...address, pincode: '000000' } })).ok,
    'negative PIN serviceability')
  const stale = await stub.proposeAction('address-case', 1, action)
  check(stale.ok, 'address proposal with positive serviceability' + (stale.ok ? '' : ` (${stale.code})`))
  await stub.editEncryptedProposal(stale.binding.proposalId, env.TENANT_ENCRYPTION_KEY, name, 'stale-pin')
  check(!(await stub.confirmAction(stale.binding)).ok, 'stale PIN rejected')
  const mismatched = await stub.proposeAction('address-case', stale.binding.revision, action)
  check(mismatched.ok, 'revised address proposal')
  await stub.editEncryptedProposal(mismatched.binding.proposalId, env.TENANT_ENCRYPTION_KEY, name, 'other-pin')
  check(!(await stub.confirmAction(mismatched.binding)).ok, 'mismatched PIN rejected')
  const protectedProposal = await stub.proposeAction('address-case', mismatched.binding.revision, action)
  check(protectedProposal.ok, 'address proposal persisted')
  await stub.assertEncryptedJournal()
  await stub.alterProposal(protectedProposal.binding.proposalId, 'tamper')
  check(!(await stub.confirmAction(protectedProposal.binding)).ok, 'unauthenticated proposal rejected')

  const prepaid = await caseProposal(stub, 'prepaid', { kind: 'paymentMode', awb: 'cmd-prepaid', body: { mode: 'prepaid' } })
  const prepaidCommand = await stub.confirmAction(prepaid)
  check(prepaidCommand.ok, 'prepaid command admitted')
  await waitFor(stub, prepaidCommand.commandId, ['VERIFIED'])
  const afterSuccess = await stub.suppressShipment('prepaid')
  check(afterSuccess?.contact === 'SUPPRESSED' && afterSuccess.appointment === 'synthetic-afternoon' &&
    (await stub.commandStatus(prepaidCommand.commandId))?.status === 'VERIFIED', 'STOP after success preserved operation')

  const stopFirst = await caseProposal(stub, 'stop-first', {
    kind: 'reattempt', awb: 'cmd-stop-before', body: { date: nextDate(), slot: 'morning', note: '' },
  })
  const stopCommand = await stub.confirmAction(stopFirst)
  check(stopCommand.ok, 'STOP before dispatch test admitted')
  await stub.suppressShipment('stop-first')
  await waitFor(stub, stopCommand.commandId, ['CANCELLED_BEFORE_DISPATCH'])
  check((await stub.getCase('stop-first'))?.workflow === 'NEEDS_HUMAN', 'STOP projected cancelled workflow without dispatch')
  check((await stub.commandHistory('cmd-stop-before')).every(({ path }) => path.endsWith('/opt-out')), 'STOP blocked ordinary POST')

  const queued = await caseProposal(stub, 'queued', {
    kind: 'reattempt', awb: 'cmd-deferred', body: { date: nextDate(), slot: 'morning', note: '' },
  })
  await stub.delayOutbound(650)
  const deferred = await stub.confirmAction(queued)
  check(deferred.ok && (await stub.commandHistory('cmd-deferred')).length === 0, 'provider cooldown prevents dispatch')
  await waitFor(stub, deferred.commandId, ['VERIFIED'])

  const vulnerable = await caseProposal(stub, 'protected', {
    kind: 'reattempt', awb: 'cmd-tampered', body: { date: nextDate(), slot: 'morning', note: '' },
  })
  const protectedCommand = await stub.confirmAction(vulnerable)
  check(protectedCommand.ok, 'command stored')
  await stub.tamperCommand(protectedCommand.commandId)
  await waitFor(stub, protectedCommand.commandId, ['NEEDS_HUMAN'])
  check((await stub.commandHistory('cmd-tampered')).length === 0, 'command integrity failure blocked POST')

  const tenant = await rateTenant(env, policyKey)
  const unknown = await tenant.stub.createCase('unknown', 'cmd-unknown')
  check(unknown !== null, 'unknown provider fixture')
  await tenant.stub.updateWorkflow('unknown', 0, 'COLLECTING')
  check(!(await tenant.stub.proposeAction('unknown', 1, {
    kind: 'rto', awb: 'cmd-unknown', body: { reason: 'Synthetic' },
  })).ok, 'unknown state does not authorize')
  check(!(await tenant.stub.confirmAction({
    tenant: tenant.name, proposalId: 'fabricated', conversationId: 'unknown', awb: 'cmd-unknown', revision: 2,
  })).ok, 'fabricated evidence untrusted')
  await tenant.stub.scanTmsNdr({ status: 'open' })
  await tenant.stub.createCase('quarantine', 'cmd-quarantined')
  await tenant.stub.updateWorkflow('quarantine', 0, 'COLLECTING')
  check(!(await tenant.stub.proposeAction('quarantine', 1, {
    kind: 'rto', awb: 'cmd-quarantined', body: { reason: 'Synthetic' },
  })).ok, 'conflicting NDR identity quarantined')
  const { stub: fenced } = await rateTenant(env, fenceKey)
  const fencedProposal = await caseProposal(fenced, 'fenced', {
    kind: 'reattempt', awb: 'cmd-fenced', body: { date: nextDate(), slot: 'morning', note: '' },
  })
  const fencedCommand = await fenced.confirmAction(fencedProposal)
  check(fencedCommand.ok, 'fence test command admitted')
  await fenced.expireDispatch(fencedCommand.commandId)
  await fenced.replayAlarm()
  await waitFor(fenced, fencedCommand.commandId, ['VERIFIED'])
  await new Promise((resolve) => setTimeout(resolve, 500))
  check((await fenced.commandStatus(fencedCommand.commandId))?.status === 'VERIFIED' &&
    (await fenced.commandHistory('cmd-fenced')).length === 1, 'stale dispatch completion fenced')
  const expiredReplay = await fenced.authorizeReplay(fencedCommand.commandId)
  check(!expiredReplay.ok, 'verified or stale command cannot replay')
  await fenced.exerciseDeferredReadBack(fencedCommand.commandId, false)
  await fenced.exerciseDeferredReadBack(fencedCommand.commandId, true)
  check((await fenced.commandHistory('cmd-fenced')).length === 1, 'deferred recovery never sends a second POST')
  const timeoutProposal = await caseProposal(fenced, 'timeout', {
    kind: 'reattempt', awb: 'cmd-timeout', body: { date: nextDate(), slot: 'morning', note: '' },
  })
  const timeout = await fenced.confirmAction(timeoutProposal)
  check(timeout.ok, 'timeout test admitted')
  await waitFor(fenced, timeout.commandId, ['VERIFIED'])
  check((await fenced.commandHistory('cmd-timeout')).length === 1, 'synthetic effect survived timeout with no retry')

  const sameBody: MutationInput = {
    kind: 'address', awb: 'cmd-new-command',
    body: { line1: 'Synthetic shared body', landmark: 'Gate', city: 'Example', pincode: '123456' },
  }
  const earlier = await fenced.confirmAction(await caseProposal(fenced, 'new-first', sameBody))
  check(earlier.ok, 'first address command admitted')
  await waitFor(fenced, earlier.commandId, ['VERIFIED'])
  const later = await fenced.confirmAction(await caseProposal(fenced, 'new-second', sameBody))
  check(later.ok && later.commandId !== earlier.commandId, 'later authorization creates a new command')
  await waitFor(fenced, later.commandId, ['OBSERVED'])
  const sameHistory = await fenced.commandHistory(sameBody.awb)
  check(sameHistory.length === 2 && sameHistory[0].digest === sameHistory[1].digest &&
    sameHistory[0].key !== sameHistory[1].key, 'same bytes with new authorization get a distinct key')
  await fenced.assertEncryptedJournal()

  const takeover = await caseProposal(fenced, 'human-first', {
    kind: 'reattempt', awb: 'cmd-human-first', body: { date: nextDate(), slot: 'morning', note: '' },
  })
  check((await fenced.takeOver('human-first', takeover.revision)).ok, 'takeover accepted before confirmation')
  check(!(await fenced.confirmAction(takeover)).ok, 'takeover invalidated the previously active proposal')

  const delayedDate = nextDate()
  const invalidReplay = await fenced.confirmAction(await caseProposal(fenced, 'invalid-replay', {
    kind: 'reattempt', awb: 'cmd-replay-invalid', body: { date: delayedDate, slot: 'morning', note: '' },
  }))
  check(invalidReplay.ok, 'invalid replay test admitted')
  await waitFor(fenced, invalidReplay.commandId, ['NEEDS_HUMAN'])
  await fenced.delayOutbound(400)
  check((await fenced.authorizeReplay(invalidReplay.commandId)).ok, 'replay was authorized before STOP')
  await fenced.suppressShipment('invalid-replay')
  check(!(await fenced.authorizeReplay(invalidReplay.commandId)).ok, 'STOP blocked replay after absent effect')
  await fenced.publishDelayedReattempt('cmd-replay-invalid', delayedDate)
  const recovered = await waitFor(fenced, invalidReplay.commandId, ['VERIFIED'])
  check(recovered.attempts === 1 && (await fenced.getCase('invalid-replay'))?.workflow === 'VERIFIED_RESOLVED',
    'STOP retained first-attempt reconciliation and projected its verified workflow')
  check((await fenced.commandHistory('cmd-replay-invalid')).filter(({ path }) => path.endsWith('/reattempt')).length === 1,
    'STOP after replay approval did not dispatch another ordinary mutation')
  return { ok: true }
}

async function operatorGrant(env: TestEnv, tenant: string): Promise<OperatorGrant> {
  check(env.OPS_RESOLUTION_KEY, 'synthetic operator key configured')
  const raw = Uint8Array.from(env.OPS_RESOLUTION_KEY.match(/../g)!, (part) => Number.parseInt(part, 16))
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const grant = { tenant, actor: 'synthetic-operator', expiresAt: Date.now() + 120_000 }
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(operatorGrantMessage(grant)))
  return { ...grant, signature: Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join('') }
}

async function verifyNativeReadiness(env: TestEnv) {
  const { stub, name } = await rateTenant(env, commandKey)
  const { stub: other, name: otherName } = await rateTenant(env, policyKey)
  const awb = 'cmd-observed-native'
  const action: MutationInput = { kind: 'address', awb, body: { line1: 'Synthetic street', landmark: 'Gate', city: 'Example', pincode: '123456' } }
  const first = await stub.confirmAction(await caseProposal(stub, 'native-first', action))
  check(first.ok, 'native first admission')
  await waitFor(stub, first.commandId, ['VERIFIED'])
  const secondBinding = await caseProposal(stub, 'native-second', action)
  const staleCompetitor = await caseProposal(stub, 'native-stale-competitor', action)
  const second = await stub.confirmAction(secondBinding)
  check(second.ok, 'native second admission')
  const status = await waitFor(stub, second.commandId, ['OBSERVED'])
  const beforeDigest = await stub.persistedDigest(second.commandId)
  const grant = await operatorGrant(env, name)
  const current = await stub.getCase('native-second')
  check(current, 'observed case available')
  const binding = { tenant: name, awb, commandId: second.commandId, fence: status.fence, version: current.version }
  const reason = 'Reviewed the independent shipment state and command history.'
  const ack = { ...binding, disposition: 'ACKNOWLEDGE_AND_RETAIN_LOCK' as const, evidenceRef: second.commandId, reason }
  check(!(await stub.resolveObserved({ ...grant, signature: '0'.repeat(64) }, ack)).ok, 'unauthorized resolution blocked')
  check(!(await other.resolveObserved(grant, ack)).ok, 'foreign grant blocked')
  check(!(await stub.resolveObserved(await operatorGrant(env, otherName), ack)).ok, 'foreign tenant signature blocked')
  check(!(await stub.resolveObserved(grant, { ...ack, awb: 'cmd-wrong' })).ok, 'wrong shipment blocked')
  check(!(await stub.resolveObserved(grant, { ...ack, commandId: first.commandId })).ok, 'wrong state blocked')
  check(!(await stub.resolveObserved(grant, { ...ack, fence: binding.fence + 1 })).ok, 'wrong command fence blocked')
  check(!(await stub.resolveObserved(grant, { ...ack, reason: ' ' })).ok, 'missing reason blocked')
  check(!(await stub.resolveObserved(grant, { ...ack, evidenceRef: 'forged' })).ok, 'untrusted acknowledgment reference blocked')
  const attempts = await Promise.all([stub.resolveObserved(grant, ack), stub.resolveObserved(grant, ack)])
  check(attempts.filter((result) => result.ok).length === 1, 'one concurrent acknowledgment wins')
  check(!(await stub.resolveObserved(grant, ack)).ok, 'stale duplicate acknowledgment blocked')
  await stub.createCase('native-blocked', awb)
  await stub.updateWorkflow('native-blocked', 0, 'COLLECTING')
  check(!(await stub.proposeAction('native-blocked', 1, action)).ok, 'acknowledgment retains shipment lock')
  const afterAck = await stub.getCase('native-second')
  check(afterAck, 'acknowledged case available')
  const releaseBinding = { ...binding, version: afterAck.version }
  const review = await stub.reviewObserved(grant, releaseBinding)
  check(review.ok && review.releaseEligible, 'trusted fresh read-back for exact observed command')
  const oldRelease = { ...releaseBinding, disposition: 'AUTHORIZE_LOCK_RELEASE' as const, reason, evidenceRef: review.evidenceId }
  await stub.changeReviewEvidence(awb, true)
  const contrary = await stub.reviewObserved(grant, releaseBinding)
  check(contrary.ok && !contrary.releaseEligible, 'contradictory trusted review is insufficient for release')
  check(!(await stub.resolveObserved(grant, oldRelease)).ok, 'new contradictory review invalidated prior positive evidence')
  await stub.changeReviewEvidence(awb, false)
  const rechecked = await stub.reviewObserved(grant, releaseBinding)
  check(rechecked.ok && rechecked.releaseEligible, 'fresh positive review after conflict')
  const release = { ...oldRelease, evidenceRef: rechecked.evidenceId }
  check(!(await stub.resolveObserved(grant, { ...release, evidenceRef: second.commandId })).ok, 'historical record alone cannot release')
  const released = await Promise.all([stub.resolveObserved(grant, release), stub.resolveObserved(grant, release)])
  check(released.filter((result) => result.ok).length === 1, 'one concurrent lock release wins')
  const audit = await stub.observedAudit(awb)
  check(audit.command.status === 'OBSERVED' && audit.command.evidence === 'OBSERVED' && audit.command.lock_released === 1 &&
    audit.resolutions.length === 2 && await stub.persistedDigest(second.commandId) === beforeDigest, 'durable evidence and audit preserved')
  check((await stub.commandHistory(awb)).length === 2 && !(await stub.authorizeReplay(second.commandId)).ok, 'resolution cannot send or replay')
  check((await stub.confirmAction(secondBinding)).ok && (await stub.commandHistory(awb)).length === 2, 'old confirmation only identifies original command')
  check(!(await stub.confirmAction(staleCompetitor)).ok, 'release invalidated preexisting active proposal')
  const fresh = await caseProposal(stub, 'native-fresh', action)
  check((await stub.commandHistory(awb)).length === 2, 'fresh proposal has no automatic effect')
  const later = await stub.confirmAction(fresh)
  check(later.ok && later.commandId !== second.commandId, 'fresh confirmation required after release')
  await waitFor(stub, later.commandId, ['OBSERVED'])
  await stub.verifyV5Rollback()

  await other.verifyExactCaseCutoff()
  const expiredAwb = 'cmd-deadline'
  const expiredAction: MutationInput = { kind: 'reattempt', awb: expiredAwb, body: { date: nextDate(), slot: 'morning', note: '' } }
  const queued = await caseProposal(other, 'deadline', expiredAction)
  await other.delayOutbound(300)
  const admitted = await other.confirmAction(queued)
  check(admitted.ok, 'command queued before cutoff')
  await other.setRecoveryDeadline(expiredAwb, Date.now())
  await waitFor(other, admitted.commandId, ['CANCELLED_BEFORE_DISPATCH'])
  check((await other.commandHistory(expiredAwb)).length === 0, 'queued expired command cannot dispatch')
  const window = await other.recoveryWindow(expiredAwb)
  await other.createCase('deadline-reopened', expiredAwb)
  check((await other.recoveryWindow(expiredAwb)).deadline === window.deadline &&
    !(await other.updateWorkflow('deadline-reopened', 0, 'COLLECTING')).applied, 'new conversation cannot reset expired admission')

  await other.clearCooldown()
  const duringAwb = 'cmd-during-native'
  const during = await other.confirmAction(await caseProposal(other, 'native-during', {
    kind: 'reattempt', awb: duringAwb, body: { date: nextDate(), slot: 'morning', note: '' },
  }))
  check(during.ok, 'before cutoff operation admitted')
  await waitFor(other, during.commandId, ['DISPATCHING'])
  await other.setRecoveryDeadline(duringAwb, Date.now())
  const ended = await waitFor(other, during.commandId, ['VERIFIED'])
  check(ended.evidence === 'ATTRIBUTED' && (await other.commandHistory(duringAwb)).length === 1, 'in-flight read-back continues after cutoff')
  const rate = await rateTenant(env, rateClock)
  await rate.stub.verifyReservationConsumption()
  return { originalId: second.commandId, digest: beforeDigest, deadline: window.deadline }
}

async function verifyNativeRestart(env: TestEnv, id: string) {
  const { stub } = await rateTenant(env, commandKey)
  const { stub: other } = await rateTenant(env, policyKey)
  const status = await stub.commandStatus(id)
  check(status?.status === 'OBSERVED' && status.lockReleased, 'resolution persisted after restart')
  const audit = await stub.observedAudit('cmd-observed-native', id)
  check(audit.resolutions.length === 2 && audit.resolutions[0].disposition === 'ACKNOWLEDGE_AND_RETAIN_LOCK' &&
    audit.resolutions[1].disposition === 'AUTHORIZE_LOCK_RELEASE', 'both audit dispositions persisted after restart')
  const window = await other.recoveryWindow('cmd-deadline')
  check(window.deadline <= Date.now(), 'expired admission persisted after restart')
  return { digest: await stub.persistedDigest(id), deadline: window.deadline }
}

export default {
  async fetch(request: Request, env: TestEnv) {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/__runtime/')) return healthApp.fetch(request, env)
    if (url.hostname !== '127.0.0.1' || request.method !== 'POST' || env.RELAY_RUNTIME_TESTS !== '1' ||
        !env.RELAY_RUNTIME_TOKEN || request.headers.get('Authorization') !== `Bearer ${env.RELAY_RUNTIME_TOKEN}`) {
      return new Response('Not Found', { status: 404 })
    }
    try {
      switch (url.pathname) {
        case '/__runtime/rejected-evaluator-credentials': {
          check(env.EVAL_ENABLED === 'true' && env.RELAY_RUNTIME_NATIVE !== '1' && env.TMS_MUTATIONS_ENABLED !== 'true',
            'isolated synthetic rejection observation')
          const states = await Promise.all([450, 451, 452].map(async (suffix) => {
            const identity = await tenantIdentity(env.TENANT_IDENTITY_KEY, `${conversationKey}-${suffix}`)
            return env.TENANTS.getByName(identity).rejectedCredentialState()
          }))
          return Response.json({ tenantBindings: states.reduce((n, state) => n + state.bound, 0),
            recoveryRows: states.reduce((n, state) => n + state.recoveries, 0) })
        }
        case '/__runtime/customer-bootstrap': {
          const { awb, locale, tenant, expired } = await request.json<{ awb: string; locale: Locale; tenant: number; expired?: boolean }>()
          check(env.CUSTOMER_ENABLED === 'true' && env.RELAY_RUNTIME_NATIVE !== '1' && env.TMS_MUTATIONS_ENABLED !== 'true' &&
            /^[a-z0-9-]+$/u.test(awb) && locales.includes(locale) && Number.isInteger(tenant) && tenant >= 600 && tenant <= 699,
          'isolated synthetic customer bootstrap')
          const { stub } = await rateTenant(env, `${conversationKey}-${tenant}`)
          const cookie = await stub.prepareCustomer(awb, locale, expired === true)
          return new Response(null, { status: 204, headers: {
            'Set-Cookie': `${cookieName}=${cookie}; Path=/; Secure; HttpOnly; SameSite=Strict`, 'Cache-Control': 'no-store',
          } })
        }
        case '/__runtime/customer-state': {
          const { action } = await request.json<{ action: string }>()
          const value = request.headers.get('Cookie')?.startsWith(cookieName + '=') ? request.headers.get('Cookie')!.slice(cookieName.length + 1) : ''
          const access = await openCustomerAuthorization(env.TENANT_ENCRYPTION_KEY, value)
          check(access && env.CUSTOMER_ENABLED === 'true', 'synthetic customer control authorization')
          return Response.json(await env.TENANTS.getByName(access.tenant).customerFixture(access.id, action))
        }
        case '/__runtime/evaluator': {
          const { handle, operation } = await request.json<{handle: string; operation: string}>()
          const route = await openEvaluatorHandle(env.TENANT_ENCRYPTION_KEY, handle)
          check(route, 'test evaluator route')
          return Response.json(await env.TENANTS.getByName(route.tenant).evaluatorFixture(route.id, operation))
        }
        case '/__runtime/prepare': return Response.json(await prepare(env))
        case '/__runtime/conversation': return Response.json(await verifyRecovery((secret) => rateTenant(env, secret).then(({ stub }) => stub)))
        case '/__runtime/conversation-resume': return Response.json(await resumeRecovery(
          (secret) => rateTenant(env, secret).then(({ stub }) => stub), url.searchParams,
        ))
        case '/__runtime/migration-observed': {
          const { stub } = await rateTenant(env, fenceKey)
          const audit = await stub.observedAudit('cmd-new-command')
          check(audit.command.status === 'OBSERVED' && audit.command.lock_released === 0 && audit.command.evidence === 'OBSERVED' &&
            audit.command.authorized_version > 0 && audit.command.workflow_version >= audit.command.authorized_version && audit.resolutions.length === 0,
          'populated v4 observed command and versions preserved')
          await stub.verifyV6Rollback()
          await stub.verifyV5Rollback()
          await stub.assertEncryptedJournal()
          return Response.json({ ok: true })
        }
        case '/__runtime/native-readiness': return Response.json(await verifyNativeReadiness(env))
        case '/__runtime/native-restart': return Response.json(await verifyNativeRestart(env, url.searchParams.get('id') ?? ''))
        case '/__runtime/commands-policy': return Response.json(await verifyAdditionalPolicy(env))
        case '/__runtime/commands': return Response.json(await verifyCommands(env))
        case '/__runtime/command-abrupt': {
          const { stub } = await rateTenant(env, commandKey)
          const proposal = await caseProposal(stub, 'abrupt', {
            kind: 'reattempt', awb: 'cmd-abrupt', body: { date: nextDate(), slot: 'morning', note: '' },
          })
          const result = await stub.confirmAction(proposal)
          check(result.ok, 'abrupt restart command admitted')
          return Response.json(await stub.interruptSnapshot(result.commandId))
        }
        case '/__runtime/command-restart':
        case '/__runtime/command-abrupt-restart': {
          const id = url.searchParams.get('id')
          check(id && /^[0-9a-f-]{36}$/.test(id), 'synthetic restart ID')
          const { stub } = await rateTenant(env, commandKey)
          const status = await waitFor(stub, id, ['VERIFIED'])
          return Response.json({ status, digest: await stub.persistedDigest(id), history: await stub.commandHistory(url.pathname.endsWith('abrupt-restart') ? 'cmd-abrupt' : 'cmd-lost') })
        }
        case '/__runtime/rate-setup': return Response.json(await verifyRateSetup(env))
        case '/__runtime/rate-restart': return Response.json(await verifyRateRestart(env))
        case '/__runtime/snapshot': return Response.json(await snapshot(env))
        case '/__runtime/replay-alarm': {
          const identity = await tenantIdentity(env.TENANT_IDENTITY_KEY, credentialA)
          // Explicit duplicate injection is separate from the actual scheduled alarms.
          await env.TENANTS.getByName(identity).replayAlarm()
          return Response.json(await snapshot(env))
        }
        default: return new Response('Not Found', { status: 404 })
      }
    } catch (error) {
      const message = error instanceof Error && /^(Assertion failed:|Negative control)/.test(error.message)
        ? error.message
        : 'Runtime fixture operation failed'
      return Response.json({ error: message }, { status: 500 })
    }
  },
}
