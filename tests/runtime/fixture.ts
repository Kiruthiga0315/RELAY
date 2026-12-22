import healthApp from '../../worker/app'
import { TenantCoordinator as Coordinator } from '../../worker/tenant/coordinator'
import { decryptCredential, encryptCredential, tenantIdentity, type CredentialEnvelope } from '../../worker/tenant/credentials'
import { resolveTenant, type TenantEnv } from '../../worker/tenant/identity'
import { initializeSchema } from '../../worker/tenant/schema'

interface TestEnv extends Omit<TenantEnv, 'TENANTS'> {
  TENANTS: DurableObjectNamespace<TenantCoordinator>
  RELAY_RUNTIME_TESTS?: string
  RELAY_RUNTIME_TOKEN?: string
}

const credentialA = 'synthetic-relay-runtime-credential-alpha'
const credentialB = 'synthetic-relay-runtime-credential-beta'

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
    check(this.sql.exec<{ version: number }>('SELECT version FROM schema_version').one().version === 1, 'version rollback')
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
  return {
    state, followUp, separate, inspection,
  }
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
