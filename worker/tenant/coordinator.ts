import { ConversationOrchestrator } from '../conversation/orchestrator'
import type { Locale, Turn } from '../conversation/contracts'
import { CommandJournal, type SandboxMutationScope } from '../commands/journal.js'
import { canTransition } from '../commands/policy.js'
import type { MutationInput, ReadResponses } from '../tms/contracts'
import { DurableObject } from 'cloudflare:workers'
import { decryptCredential, isCredentialEnvelope, tenantIdentity, type CredentialEnvelope } from './credentials'
import { initializeSchema, recoveryWindowMs, type Workflow } from './schema'
import { createTmsClient } from '../tms/client'
import { readRequest, scanQuery, type ReadRequest } from '../tms/contracts'
import { failure, type ReadOperation } from '../tms/errors'
import type { z } from 'zod'
import { sqliteRateBudget, rateLimit } from '../tms/rate-limit'
import { authorizedOperator, type OperatorGrant } from '../commands/operator'
import { tmsOrigin } from '../tms/contracts'
import { validTmsCredential } from '../tms/transport'
import { EvaluatorSession } from '../evaluator/session'
import { sealEvaluatorHandle } from '../evaluator/handle'
import { CustomerChannel } from '../customer/channel'
import type { CustomerAuthorization } from '../customer/authorization'
import type { CustomerTurn } from '../customer/contract'
import type { SyntheticWriteGuard } from '../commands/synthetic-write'

interface TenantSettings {
  CUSTOMER_ENABLED?: string
  EVAL_ENABLED?: string
  TENANT_IDENTITY_KEY?: string
  TENANT_ENCRYPTION_KEY?: string
  TMS_BASE_URL?: string
  TMS_REQUESTS_PER_MINUTE?: string
  TMS_MUTATIONS_ENABLED?: string
  OPS_RESOLUTION_KEY?: string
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
  #journal: CommandJournal
  #conversation: ConversationOrchestrator
  #evaluator: EvaluatorSession
  #customer: CustomerChannel
  #workflowClock: () => number
  #syntheticMutation: boolean
  #nativeMutation: boolean
  #sandbox?: SandboxMutationScope
  #writeGuard?: SyntheticWriteGuard

  constructor(ctx: DurableObjectState, env: TenantSettings, sendTmsRequest: typeof fetch = fetch,
    syntheticMutation?: typeof fetch, sandbox?: SandboxMutationScope, workflowClock = Date.now, writeGuard?: SyntheticWriteGuard) {
    super(ctx, env)
    if (syntheticMutation && sandbox) throw new Error('Conflicting command transport modes')
    if (writeGuard && (syntheticMutation || sandbox)) throw new Error('Conflicting command transport modes')
    this.#sendTmsRequest = sendTmsRequest
    this.#workflowClock = workflowClock
    initializeSchema(ctx.storage)
    this.#syntheticMutation = syntheticMutation !== undefined
    this.#sandbox = sandbox
    this.#writeGuard = writeGuard
    this.#nativeMutation = !writeGuard && !sandbox && !syntheticMutation && env.TMS_MUTATIONS_ENABLED === 'true' &&
      (!env.TMS_BASE_URL || env.TMS_BASE_URL === tmsOrigin || env.TMS_BASE_URL === `${tmsOrigin}/`)
    this.#journal = new CommandJournal({
      storage: ctx.storage, tenant: () => ctx.id.name ??
        this.#sql.exec<{ identity: string }>('SELECT identity FROM tenant WHERE id=1').toArray()[0]?.identity,
      secret: env.TENANT_ENCRYPTION_KEY, syntheticMutation, sandbox, writeGuard,
      nativeMutation: this.#nativeMutation ? sendTmsRequest : undefined,
      shipment: async (awb, deadline, admit) => {
        const access = await this.#tenantTmsClient('shipment')
        return access.ok ? access.client.getShipment(awb, { deadline, admit }) : access
      },
      pincode: async (pin, deadline, admit) => {
        const access = await this.#tenantTmsClient('pincode')
        return access.ok ? access.client.getPincodeServiceability(pin, { deadline, admit }) : access
      },
      credential: () => this.#credential(),
      rate: () => sqliteRateBudget(ctx.storage, rateLimit(env.TMS_REQUESTS_PER_MINUTE)),
      schedule: (work) => ctx.blockConcurrencyWhile(async () => {
        const due = Date.now() + batchPauseMs
        const alarm = await ctx.storage.getAlarm()
        if ((this.#syntheticMutation || this.#sandbox || this.#nativeMutation || this.#writeGuard) && (alarm === null || alarm > due)) await ctx.storage.setAlarm(due)
        return work()
      }),
    })
    this.#conversation = new ConversationOrchestrator({
      storage: ctx.storage,
      tenant: () => ctx.id.name ?? this.#sql.exec<{ identity: string }>('SELECT identity FROM tenant WHERE id=1').toArray()[0]?.identity,
      getCase: (id) => this.getCase(id),
      createCase: (id, awb) => this.createCase(id, awb),
      updateWorkflow: (id, version, workflow) => this.updateWorkflow(id, version, workflow),
      journal: this.#journal,
      admit: async (awb) => {
        if (writeGuard) {
          const credential = await this.#credential()
          if (!credential) return { ok: false, code: 'PROVIDER_UNAVAILABLE' }
          const gate = { deadline: Date.now() + 6_000, current: () => !this.#sql.exec(`
            SELECT 1 FROM shipments WHERE awb=? AND contact='SUPPRESSED'
            UNION ALL SELECT 1 FROM conversations WHERE awb=? AND workflow='HUMAN_OWNED'`, awb, awb).toArray().length }
          const shipment = await writeGuard.shipment('admission', awb, credential, gate)
          const ndr = shipment && await writeGuard.ndr(awb, credential, gate)
          if (!ndr || this.recordNdrIdentities([ndr]).length) return { ok: false, code: 'PROVIDER_UNAVAILABLE' }
          return { ok: true, reason: ndr.reason_code }
        }
        const access = await this.#tenantTmsClient('shipment')
        if (!access.ok) return { ok: false, code: 'PROVIDER_UNAVAILABLE' }
        const shipment = await access.client.getShipment(awb)
        if (!shipment.ok) return { ok: false, code: 'PROVIDER_UNAVAILABLE' }
        if (shipment.value.awb !== awb || shipment.value.status !== 'NDR' || shipment.value.opted_out !== false) {
          return { ok: false, code: 'INELIGIBLE' }
        }
        const ndr = await this.scanTmsNdr({ status: 'open', awb, maxPages: 3 })
        if (!ndr.complete) return { ok: false, code: 'PROVIDER_UNAVAILABLE' }
        const matching = ndr.events.filter((event) => event.awb === awb)
        if (matching.length !== 1 || ndr.conflicts?.includes(awb)) return { ok: false, code: 'INELIGIBLE' }
        return { ok: true, reason: matching[0].reason_code }
      },
      wake: (at, commit) => ctx.blockConcurrencyWhile(async () => {
        const existing = await ctx.storage.getAlarm()
        if (existing === null || existing > at) await ctx.storage.setAlarm(Math.max(Date.now() + batchPauseMs, at))
        return commit()
      }),
    })
    this.#evaluator = new EvaluatorSession({
      storage: ctx.storage,
      start: (awb) => this.startRecovery(awb),
      get: (id) => this.getRecovery(id),
      turn: (turn) => this.processRecoveryTurn(turn),
      mint: (id) => {
        const tenant = ctx.id.name
        if (!tenant) throw new Error('Tenant unavailable')
        return sealEvaluatorHandle(env.TENANT_ENCRYPTION_KEY, { tenant, id })
      },
      now: Date.now,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    })
    this.#customer = new CustomerChannel({
      storage: ctx.storage,
      tenant: () => ctx.id.name,
      scope: (id) => this.getCase(id) ?? undefined,
      proposalMatches: (id, proposal) => this.#conversation.customerProposalMatches(id, proposal),
      project: (id, locale, acknowledged) => this.#conversation.customerView(id, locale, acknowledged),
      turn: (input) => writeGuard ? this.#conversation.turn(input) : this.processRecoveryTurn(input),
      committed: (id, message) => this.#conversation.customerTurnCommitted(id, message),
      identityKey: env.TENANT_IDENTITY_KEY,
      encryptionKey: env.TENANT_ENCRYPTION_KEY,
    })
    // An interrupted alarm may leave a charged write with only its journal lease.
    // Restore its wake-up from SQLite when the same isolated audience resumes.
    if (writeGuard?.pair()) void ctx.blockConcurrencyWhile(() => this.armNext())
  }

  readCustomer(auth: CustomerAuthorization) {
    return this.env.CUSTOMER_ENABLED === 'true' ? this.#customer.read(auth) : { ok: false as const, code: 'UNAUTHORIZED' }
  }

  turnCustomer(auth: CustomerAuthorization, scope: string | undefined, input: CustomerTurn) {
    return this.env.CUSTOMER_ENABLED === 'true' ? this.#customer.submit(auth, scope, input) : { ok: false as const, code: 'UNAUTHORIZED' }
  }

  ackCustomer(auth: CustomerAuthorization, scope: string | undefined, ids: string[]) {
    return this.env.CUSTOMER_ENABLED === 'true' ? this.#customer.accept(auth, scope, ids) : { ok: false as const, code: 'UNAUTHORIZED' }
  }

  localeCustomer(auth: CustomerAuthorization, scope: string | undefined, locale: Locale) {
    return this.env.CUSTOMER_ENABLED === 'true' ? this.#customer.language(auth, scope, locale) : { ok: false as const, code: 'UNAUTHORIZED' }
  }

  startEvaluation(awb: string) {
    if (this.env.EVAL_ENABLED !== 'true') return { ok: false as const, code: 'NOT_FOUND' as const }
    return this.#evaluator.start(awb)
  }

  evaluateMessage(id: string, handle: string, text: string) {
    if (this.env.EVAL_ENABLED !== 'true') return { ok: false as const, code: 'NOT_FOUND' as const }
    return this.#evaluator.message(id, handle, text)
  }

  startRecovery(awb: string, locale?: Locale) {
    this.requireTenant()
    return this.#conversation.start(awb, locale)
  }

  processRecoveryTurn(turn: Turn) {
    this.requireTenant()
    if (this.#writeGuard) return Promise.resolve({ ok: false as const, code: 'INELIGIBLE' as const })
    return this.#conversation.turn(turn)
  }

  getRecovery(id: string) {
    this.requireTenant()
    return this.#conversation.retrieve(id)
  }

  takeOverRecovery(id: string, workflowRevision: number) {
    this.requireTenant()
    return this.#conversation.takeOver(id, workflowRevision)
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

  async #credential() {
    try {
      const record = this.#sql.exec<{ identity: string; credential_envelope: string }>(
        'SELECT identity, credential_envelope FROM tenant WHERE id = 1',
      ).toArray()[0]
      if (!record || (this.ctx.id.name !== undefined && this.ctx.id.name !== record.identity) ||
          this.env.TENANT_IDENTITY_KEY?.toLowerCase() === this.env.TENANT_ENCRYPTION_KEY?.toLowerCase()) return
      const credential = await decryptCredential(
        this.env.TENANT_ENCRYPTION_KEY, record.identity, JSON.parse(record.credential_envelope) as CredentialEnvelope,
      )
      if (validTmsCredential(credential) && await tenantIdentity(this.env.TENANT_IDENTITY_KEY, credential) === record.identity) return credential
    } catch { return undefined }
  }

  async #tenantTmsClient(operation: ReadOperation) {
    if (this.#writeGuard) return failure(operation, 'CONFIGURATION_ERROR')
    try {
      const credential = await this.#credential()
      if (!credential) return failure(operation, 'AUTHENTICATION_FAILED')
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
    const page = await client.listNdrPage({ status: query.status, awb: query.awb, page: query.page }, { deadline })
    if (!page.ok) return page
    const conflicts = this.recordNdrIdentities(page.value.data)
    return conflicts.length ? { ...page, conflicts } : page
  }

  async scanTmsNdr(query: z.input<typeof scanQuery>, deadline?: number) {
    const access = await this.#tenantTmsClient('ndr')
    if (!access.ok) return { complete: false as const, events: [], nextPage: null, error: access }
    const result = await access.client.listAllNdr(query, { deadline })
    const conflicts = this.recordNdrIdentities(result.events, result.conflicts)
    return conflicts.length ? { ...result, conflicts } : result
  }

  private recordNdrIdentities(events: ReadResponses['ndr']['data'], seenConflicts: string[] = []) {
    return this.ctx.storage.transactionSync(() => {
      const conflicts = new Set(seenConflicts)
      for (const event of events) {
        const reason = event.reason_code ?? null
        const known = this.#sql.exec<{ awb: string; reason: string | null }>(
          'SELECT awb, reason FROM tms_ndr_identity WHERE id=?', event.ndr_id,
        ).toArray()[0]
        if (!known) {
          this.#sql.exec('INSERT INTO tms_ndr_identity VALUES (?,?,?)', event.ndr_id, event.awb, reason)
        } else if (known.awb !== event.awb || known.reason !== reason) {
          conflicts.add(known.awb)
          conflicts.add(event.awb)
        }
      }
      for (const awb of conflicts) this.#sql.exec('INSERT INTO tms_quarantine VALUES (?) ON CONFLICT DO NOTHING', awb)
      return [...conflicts]
    })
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
      const now = Date.now()
      this.#sql.exec('INSERT INTO recovery_windows VALUES (?,?,?) ON CONFLICT(awb) DO NOTHING', awb, now, now + recoveryWindowMs)
      this.#sql.exec('INSERT INTO conversations (id, awb) VALUES (?, ?)', id, awb)
      this.#sql.exec("INSERT INTO events (kind, conversation_id, version, created_at) VALUES ('case_created', ?, 0, ?)", id, now)
      return this.getCase(id)
    })
  }

  updateWorkflow(id: string, expected: number, workflow: Workflow) {
    this.requireTenant()
    return this.ctx.storage.transactionSync(() => {
      const current = this.getCase(id)
      if (!current || !canTransition(current.workflow, workflow)) return { applied: false as const }
      const owned = this.#sql.exec("SELECT 1 FROM conversations WHERE awb=? AND workflow='HUMAN_OWNED' LIMIT 1", current.awb).toArray().length
      const deadline = this.#sql.exec<{ deadline: number }>('SELECT deadline FROM recovery_windows WHERE awb=?', current.awb).toArray()[0]?.deadline ?? 0
      if (owned || (['CONTACTED', 'COLLECTING'].includes(workflow) && (current.contact !== 'ALLOWED' || this.#workflowClock() >= deadline))) {
        return { applied: false as const }
      }
      const updated = this.#sql.exec<{ version: number }>(`
        UPDATE conversations SET workflow = ?, version = version + 1
        WHERE id = ? AND version = ? RETURNING version
      `, workflow, id, expected).toArray()[0]
      if (!updated) return { applied: false as const }
      this.#sql.exec("UPDATE action_proposals SET status='SUPERSEDED' WHERE conversation_id=? AND status='ACTIVE'", id)
      this.#sql.exec("INSERT INTO events (kind, conversation_id, version, created_at) VALUES ('workflow_updated', ?, ?, ?)",
        id, updated.version, Date.now())
      return { applied: true as const, version: updated.version }
    })
  }

  proposeAction(id: string, version: number, action: MutationInput) {
    if (this.#writeGuard) return { ok: false as const, code: 'CUSTOMER_FLOW_REQUIRED' }
    return this.#journal.propose(id, version, action)
  }

  confirmAction(binding: Parameters<CommandJournal['confirm']>[0]) {
    if (this.#writeGuard) return { ok: false as const, code: 'CUSTOMER_FLOW_REQUIRED' }
    return this.#journal.confirm(binding)
  }

  async suppressShipment(id: string) {
    await this.#journal.stop(id)
    return this.getCase(id)
  }

  takeOver(id: string, version: number) { return this.#journal.takeover(id, version) }
  async reviewObserved(grant: OperatorGrant, binding: Parameters<CommandJournal['reviewObserved']>[1]) {
    if (!await this.#authorizeOperator(grant)) return { ok: false as const, code: 'OPERATOR_UNAUTHORIZED' }
    return this.#journal.reviewObserved(grant, binding)
  }

  async resolveObserved(grant: OperatorGrant, input: Parameters<CommandJournal['resolveObserved']>[1]) {
    if (!await this.#authorizeOperator(grant)) return { ok: false as const, code: 'OPERATOR_UNAUTHORIZED' }
    return this.#journal.resolveObserved(grant, input)
  }

  async #authorizeOperator(grant: OperatorGrant) {
    const identity = this.#sql.exec<{ identity: string }>('SELECT identity FROM tenant WHERE id=1').toArray()[0]?.identity
    const secret = this.env.OPS_RESOLUTION_KEY
    if (!secret || [this.env.TENANT_IDENTITY_KEY, this.env.TENANT_ENCRYPTION_KEY].some((key) => key?.toLowerCase() === secret.toLowerCase())) return false
    return authorizedOperator(secret, identity, grant)
  }

  commandStatus(id: string) { return this.#journal.status(id) }
  authorizeReplay(id: string) { return this.#journal.replay(id) }
  replayApprovedSandboxCommand(id: string) { return this.#journal.sandboxReplay(id) }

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
    const commandId = this.#writeGuard?.pair()?.id ?? null
    const command = this.#syntheticMutation || this.#sandbox || this.#nativeMutation || commandId ? this.#sql.exec<{ due: number | null }>(`
      SELECT MIN(due) AS due FROM (
        SELECT MIN(next_at) AS due FROM mutation_commands WHERE (? IS NULL OR (awb=? AND kind='reattempt'))
          AND (? IS NULL OR id=?)
        UNION ALL SELECT MIN(next_at) FROM optout_intents WHERE ?
      )
    `, this.#sandbox?.request.awb ?? null, this.#sandbox?.request.awb ?? null, commandId, commandId,
      Number(this.#syntheticMutation || this.#nativeMutation)).one().due : null
    const next = Math.min(wake_at ?? Infinity, command ?? Infinity, this.#conversation.nextWake() ?? Infinity)
    if (!Number.isFinite(next)) await this.ctx.storage.deleteAlarm()
    else await this.ctx.storage.setAlarm(Math.max(next, Date.now() + batchPauseMs))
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
      this.#conversation.tick(now)
      await this.armNext()
    })
    try {
      await this.#journal.step()
    } finally {
      await this.ctx.blockConcurrencyWhile(() => this.armNext())
    }
  }
}
