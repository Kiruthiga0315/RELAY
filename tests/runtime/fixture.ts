import healthApp from '../../worker/app'
import { TenantCoordinator as Coordinator } from '../../worker/tenant/coordinator'
import { decryptCredential, encryptCredential, tenantIdentity, type CredentialEnvelope } from '../../worker/tenant/credentials'
import { resolveTenant, type TenantEnv } from '../../worker/tenant/identity'
import { initializeSchema, schemaVersion } from '../../worker/tenant/schema'
import { sqliteRateBudget, rateLimit } from '../../worker/tms/rate-limit'
import { tmsOrigin } from '../../worker/tms/contracts'

interface TestEnv extends Omit<TenantEnv, 'TENANTS'> {
  TENANTS: DurableObjectNamespace<TenantCoordinator>
  RELAY_RUNTIME_TESTS?: string
  RELAY_RUNTIME_TOKEN?: string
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

  constructor(ctx: DurableObjectState, env: TestEnv) {
    super(ctx, env, async (input, init) => this.fakeUpstream(input, init))
  }

  private get sql() {
    return this.ctx.storage.sql
  }

  private async fakeUpstream(input: RequestInfo | URL, init?: RequestInit) {
    const request = new Request(input, init)
    const url = new URL(request.url)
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

export default {
  async fetch(request: Request, env: TestEnv) {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/__runtime/')) return healthApp.fetch(request)
    if (url.hostname !== '127.0.0.1' || request.method !== 'POST' || env.RELAY_RUNTIME_TESTS !== '1' ||
        !env.RELAY_RUNTIME_TOKEN || request.headers.get('Authorization') !== `Bearer ${env.RELAY_RUNTIME_TOKEN}`) {
      return new Response('Not Found', { status: 404 })
    }
    try {
      switch (url.pathname) {
        case '/__runtime/prepare': return Response.json(await prepare(env))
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
