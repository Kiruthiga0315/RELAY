import { DurableObject } from 'cloudflare:workers'
import { decryptCredential, isCredentialEnvelope, tenantIdentity, type CredentialEnvelope } from './credentials'
import { initializeSchema, type Workflow } from './schema'
import { createTmsClient } from '../tms/client'
import { readRequest, scanQuery, type ReadRequest } from '../tms/contracts'
import { failure, type ReadOperation } from '../tms/errors'
import type { z } from 'zod'
import { sqliteRateBudget, rateLimit } from '../tms/rate-limit'
import { validTmsCredential } from '../tms/transport'

interface TenantSettings {
  TENANT_IDENTITY_KEY?: string
  TENANT_ENCRYPTION_KEY?: string
  TMS_BASE_URL?: string
  TMS_REQUESTS_PER_MINUTE?: string
}

type Case = {
  id: string
  awb: string
  workflow: Workflow
  version: number
  contact: 'ALLOWED' | 'SUPPRESSED'
  voice: 'UNKNOWN' | 'ALLOWED' | 'SUPPRESSED'
  appointment: string | null
}

type Job = {
  id: string
  due_at: number
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'
  attempts: number
}

const batchSize = 3
const maxAttempts = 3
const leaseMs = 4_000
const batchPauseMs = 50

export class TenantCoordinator extends DurableObject<TenantSettings> {
  #sendTmsRequest: typeof fetch

  constructor(ctx: DurableObjectState, env: TenantSettings, sendTmsRequest: typeof fetch = fetch) {
    super(ctx, env)
    this.#sendTmsRequest = sendTmsRequest
    initializeSchema(ctx.storage)
  }

  get #sql() {
    return this.ctx.storage.sql
  }

  private requireTenant() {
    if (!this.#sql.exec('SELECT 1 FROM tenant WHERE id = 1').toArray().length) {
      throw new Error('Tenant unavailable')
    }
  }

  bindIdentity(identity: string, envelope: CredentialEnvelope) {
    if (!/^[0-9a-f]{64}$/.test(identity) || this.ctx.id.name !== identity) {
      throw new Error('Tenant unavailable')
    }
    if (!isCredentialEnvelope(envelope)) throw new Error('Credential envelope unavailable')
    const { version, nonce, ciphertext } = envelope
    this.ctx.storage.transactionSync(() => {
      this.#sql.exec(
        'INSERT INTO tenant (id, identity, credential_envelope) VALUES (1, ?, ?) ON CONFLICT(id) DO NOTHING',
        identity, JSON.stringify({ version, nonce, ciphertext }),
      )
      const { identity: current } = this.#sql.exec<{ identity: string }>('SELECT identity FROM tenant WHERE id = 1').one()
      if (current !== identity) throw new Error('Tenant unavailable')
    })
  }

  async #tenantTmsClient(operation: ReadOperation) {
    try {
      const record = this.#sql.exec<{ identity: string; credential_envelope: string }>(
        'SELECT identity, credential_envelope FROM tenant WHERE id = 1',
      ).toArray()[0]
      if (!record || this.ctx.id.name !== record.identity ||
          this.env.TENANT_IDENTITY_KEY?.toLowerCase() === this.env.TENANT_ENCRYPTION_KEY?.toLowerCase()) {
        return failure(operation, 'CONFIGURATION_ERROR')
      }
      const credential = await decryptCredential(
        this.env.TENANT_ENCRYPTION_KEY, record.identity, JSON.parse(record.credential_envelope) as CredentialEnvelope,
      )
      if (!validTmsCredential(credential) ||
          await tenantIdentity(this.env.TENANT_IDENTITY_KEY, credential) !== record.identity) {
        return failure(operation, 'AUTHENTICATION_FAILED')
      }
      return { ok: true as const, client: createTmsClient({
        credential, origin: this.env.TMS_BASE_URL || undefined, fetch: this.#sendTmsRequest,
        rate: sqliteRateBudget(this.ctx.storage, rateLimit(this.env.TMS_REQUESTS_PER_MINUTE)),
      }) }
    } catch {
      return failure(operation, 'CONFIGURATION_ERROR')
    }
  }

  async readTms(request: ReadRequest, deadline?: number) {
    const parsed = readRequest.safeParse(request)
    if (!parsed.success) return failure('ndr', 'INVALID_REQUEST')
    const query = parsed.data
    const access = await this.#tenantTmsClient(query.operation)
    if (!access.ok) return access
    const { client } = access
    if (query.operation === 'shipment') return client.getShipment(query.awb, { deadline })
    if (query.operation === 'pincode') return client.getPincodeServiceability(query.pincode, { deadline })
    return client.listNdrPage({ status: query.status, awb: query.awb, page: query.page }, { deadline })
  }

  async scanTmsNdr(query: z.input<typeof scanQuery>, deadline?: number) {
    const access = await this.#tenantTmsClient('ndr')
    if (!access.ok) return { complete: false as const, events: [], nextPage: null, error: access }
    return access.client.listAllNdr(query, { deadline })
  }

  getCase(id: string) {
    this.requireTenant()
    return this.#sql.exec<Case>(`
      SELECT c.id, c.awb, c.workflow, c.version, s.contact, s.voice, s.appointment
      FROM conversations c JOIN shipments s ON s.awb = c.awb WHERE c.id = ?
    `, id).toArray()[0] ?? null
  }

  createCase(id: string, awb: string, appointment: string | null = null) {
    this.requireTenant()
    return this.ctx.storage.transactionSync(() => {
      const existing = this.getCase(id)
      if (existing) {
        if (existing.awb !== awb) throw new Error('Conversation identity conflict')
        return existing
      }
      this.#sql.exec('INSERT INTO shipments (awb, appointment) VALUES (?, ?) ON CONFLICT(awb) DO NOTHING', awb, appointment)
      this.#sql.exec('INSERT INTO conversations (id, awb) VALUES (?, ?)', id, awb)
      this.#sql.exec("INSERT INTO events (kind, conversation_id, version, created_at) VALUES ('case_created', ?, 0, ?)", id, Date.now())
      return this.getCase(id)
    })
  }

  updateWorkflow(id: string, expected: number, workflow: Workflow) {
    this.requireTenant()
    return this.ctx.storage.transactionSync(() => {
      const updated = this.#sql.exec<{ version: number }>(`
        UPDATE conversations SET workflow = ?, version = version + 1
        WHERE id = ? AND version = ? RETURNING version
      `, workflow, id, expected).toArray()[0]
      if (!updated) return { applied: false as const }
      this.#sql.exec("INSERT INTO events (kind, conversation_id, version, created_at) VALUES ('workflow_updated', ?, ?, ?)",
        id, updated.version, Date.now())
      return { applied: true as const, version: updated.version }
    })
  }

  suppressShipment(id: string) {
    this.requireTenant()
    return this.ctx.storage.transactionSync(() => {
      const current = this.getCase(id)
      if (!current || current.contact === 'SUPPRESSED') return current
      this.#sql.exec("UPDATE shipments SET contact = 'SUPPRESSED' WHERE awb = ?", current.awb)
      this.#sql.exec('UPDATE conversations SET version = version + 1 WHERE awb = ?', current.awb)
      this.#sql.exec("INSERT INTO events (kind, conversation_id, version, created_at) VALUES ('shipment_suppressed', ?, ?, ?)",
        id, current.version + 1, Date.now())
      return this.getCase(id)
    })
  }

  getJob(id: string) {
    this.requireTenant()
    return this.#sql.exec<Job>('SELECT id, due_at, status, attempts FROM jobs WHERE id = ?', id).toArray()[0] ?? null
  }

  async scheduleJob(dedupeKey: string, dueAt: number) {
    this.requireTenant()
    if (!Number.isSafeInteger(dueAt) || dueAt < 0) throw new Error('Invalid job deadline')

    return this.ctx.blockConcurrencyWhile(async () => {
      const existing = this.#sql.exec<Job>('SELECT id, due_at, status, attempts FROM jobs WHERE dedupe_key = ?', dedupeKey).toArray()[0]
      if (existing) return existing

      // Persist a wake-up before admission. An interruption can leave an extra
      // wake-up, while a committed row already has a wake-up at or before its due time.
      const wakeAt = Math.max(Date.now() + batchPauseMs, dueAt)
      const current = await this.ctx.storage.getAlarm()
      if (current === null || wakeAt < current) await this.ctx.storage.setAlarm(wakeAt)
      const now = Date.now()
      return this.#sql.exec<Job>(`
        INSERT INTO jobs (id, dedupe_key, kind, due_at, status, created_at, updated_at)
        VALUES (?, ?, 'synthetic', ?, 'queued', ?, ?)
        RETURNING id, due_at, status, attempts
      `, crypto.randomUUID(), dedupeKey, dueAt, now, now).one()
    })
  }

  async cancelJob(id: string) {
    this.requireTenant()
    return this.ctx.blockConcurrencyWhile(async () => {
      const cancelled = this.#sql.exec(`
        UPDATE jobs SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'queued'
      `, Date.now(), id).rowsWritten > 0
      if (cancelled) await this.armNext()
      return cancelled
    })
  }

  private async armNext() {
    const { wake_at } = this.#sql.exec<{ wake_at: number | null }>(`
      SELECT MIN(wake_at) AS wake_at FROM (
        SELECT MIN(due_at) AS wake_at FROM jobs WHERE status = 'queued'
        UNION ALL SELECT MIN(lease_until) FROM jobs WHERE status = 'running'
      )
    `).one()
    if (wake_at === null) await this.ctx.storage.deleteAlarm()
    else await this.ctx.storage.setAlarm(Math.max(wake_at, Date.now() + batchPauseMs))
  }

  async alarm() {
    await this.ctx.blockConcurrencyWhile(async () => {
      const now = Date.now()
      // Leave a durable recovery wake-up before taking leases or completing work.
      await this.ctx.storage.setAlarm(now + leaseMs)
      const due = this.#sql.exec<Job>(`
        SELECT id, due_at, status, attempts FROM jobs
        WHERE (status = 'queued' AND due_at <= ?) OR (status = 'running' AND lease_until <= ?)
        ORDER BY CASE status WHEN 'running' THEN lease_until ELSE due_at END, id LIMIT ?
      `, now, now, batchSize).toArray()

      for (const job of due) {
        if (job.attempts >= maxAttempts) {
          this.#sql.exec(`
            UPDATE jobs SET status = 'failed', lease_until = NULL, updated_at = ?,
              error_category = 'lease_attempts_exhausted' WHERE id = ?
          `, now, job.id)
          continue
        }
        this.#sql.exec(`
          UPDATE jobs SET status = 'running', lease_until = ?, attempts = attempts + 1,
            updated_at = ? WHERE id = ?
        `, now + leaseMs, now, job.id)
        this.ctx.storage.transactionSync(() => {
          this.#sql.exec(`
            INSERT INTO events (kind, job_id, created_at) VALUES ('synthetic_completed', ?, ?)
            ON CONFLICT(job_id) DO NOTHING
          `, job.id, now)
          this.#sql.exec("UPDATE jobs SET status = 'completed', lease_until = NULL, updated_at = ? WHERE id = ?", now, job.id)
        })
      }
      await this.armNext()
    })
  }
}
