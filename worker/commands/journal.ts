import { decryptCredential, encryptCredential, type CredentialEnvelope } from '../tenant/credentials'
import { recoveryWindowMs, type Workflow } from '../tenant/schema'
import type { OperatorGrant } from './operator'
import { prepareMutation, type MutationInput, type PreparedMutation, type ReadResponses } from '../tms/contracts'
import type { TmsFailure, TmsResult } from '../tms/errors'
import type { RateBudget } from '../tms/transport'
import { allowedDate } from '../tms/contracts'
import { baseline, effectMatches, eligible, reconcile } from './policy'
import { hasFreshReservation, mutationUrl, sendMutation } from './mutation'
import type { SyntheticWriteGuard } from './synthetic-write'
import { failure } from '../tms/errors'

type LocalCase = { id: string; awb: string; workflow: Workflow; version: number; contact: string }
type Proposal = {
  id: string; conversation_id: string; awb: string; revision: number; expires_at: number
  envelope: string; status: string
}
type Command = {
  id: string; logical_id: string; conversation_id: string; awb: string; authorized_version: number
  workflow_version: number; created_at: number
  kind: PreparedMutation['kind']; envelope: string; baseline: string | null; status: string
  reconcile_until: number | null; lock_released: number
  attempts: number; checks: number; fence: number; next_at: number | null; evidence: string | null
}
type ProposalBody = {
  request: PreparedMutation
  pin: { value: string; at: number } | null
  ownership: { awb: string; status: string; optedOut?: boolean; at: number } | null
}
type CommandBody = ProposalBody & { key: string; logicalId: string; version: number }
type Confirmation = { tenant: string; conversationId: string; awb: string; proposalId: string; revision: number; parcelRefused?: true }

type ObservedBinding = { tenant: string; awb: string; commandId: string; version: number; fence: number }
type ObservedResolution = ObservedBinding & {
  disposition: 'ACKNOWLEDGE_AND_RETAIN_LOCK' | 'AUTHORIZE_LOCK_RELEASE'
  reason: string
  evidenceRef: string
}

export type SandboxMutationScope = {
  tenant: string
  request: PreparedMutation
  send: typeof fetch
  mode: 'reattempt' | 'replay'
  commandId?: string
}

interface JournalIO {
  storage: DurableObjectStorage
  tenant(): string | undefined
  secret?: string
  schedule<T>(work: () => T): Promise<T>
  shipment(awb: string, deadline?: number, admit?: () => boolean): Promise<TmsResult<ReadResponses['shipment']>>
  pincode(pin: string, deadline?: number, admit?: () => boolean): Promise<TmsResult<ReadResponses['pincode']>>
  credential(): Promise<string | undefined>
  rate(): RateBudget
  nativeMutation?: typeof fetch
  syntheticMutation?: typeof fetch
  sandbox?: SandboxMutationScope
  writeGuard?: SyntheticWriteGuard
}

const ttl = 5 * 60_000
const lease = 15_000
const pollDelay = 450
const maxChecks = 3
const commandLifetime = recoveryWindowMs
const lateReconciliationMs = 45_000
const deny = (code: string) => ({ ok: false as const, code })

export class CommandJournal {
  constructor(private io: JournalIO) {}

  private get sql() { return this.io.storage.sql }
  private tx<T>(work: () => T) { return this.io.storage.transactionSync(work) }
  private event(kind: string, conversationId: string) {
    this.sql.exec('INSERT INTO events (kind, conversation_id, created_at) VALUES (?, ?, ?)', kind, conversationId, Date.now())
  }

  private local(id: string) {
    return this.sql.exec<LocalCase>(`
      SELECT c.id, c.awb, c.workflow, c.version, s.contact
      FROM conversations c JOIN shipments s ON s.awb=c.awb WHERE c.id=?
    `, id).toArray()[0]
  }

  private quarantined(awb: string) {
    return this.sql.exec('SELECT 1 FROM tms_quarantine WHERE awb=?', awb).toArray().length > 0
  }

  private seal(purpose: string, value: unknown) {
    const tenant = this.io.tenant()
    if (!tenant) throw new Error('Tenant unavailable')
    return encryptCredential(this.io.secret, tenant, JSON.stringify(value), purpose).then(JSON.stringify)
  }

  private async open<T>(purpose: string, value: string): Promise<T> {
    const tenant = this.io.tenant()
    if (!tenant) throw new Error('Tenant unavailable')
    return JSON.parse(await decryptCredential(this.io.secret, tenant, JSON.parse(value) as CredentialEnvelope, purpose)) as T
  }

  private proposal(id: string) {
    return this.sql.exec<Proposal>('SELECT * FROM action_proposals WHERE id=?', id).toArray()[0]
  }

  private command(id: string) {
    return this.sql.exec<Command>('SELECT * FROM mutation_commands WHERE id=?', id).toArray()[0]
  }

  private humanOwned(awb: string) {
    return this.sql.exec("SELECT 1 FROM conversations WHERE awb=? AND workflow='HUMAN_OWNED' LIMIT 1", awb).toArray().length > 0
  }

  private ordinaryConflict(awb: string) {
    return this.sql.exec(`
      SELECT 1 FROM mutation_commands WHERE awb=? AND kind<>'optOut' AND status NOT IN ('VERIFIED','CANCELLED_BEFORE_DISPATCH') AND lock_released=0
    `, awb).toArray().length > 0
  }

  private deadline(awb: string) {
    return this.sql.exec<{ deadline: number }>('SELECT deadline FROM recovery_windows WHERE awb=?', awb).toArray()[0]?.deadline ?? 0
  }

  private dispatchDeadline(command: Command) {
    return Math.min(command.created_at + commandLifetime, this.deadline(command.awb))
  }

  private dispatchStillWithinDeadline(command: Command) {
    const cutoff = command.kind === 'optOut' ? command.created_at + commandLifetime : this.dispatchDeadline(command)
    return Date.now() < cutoff
  }

  async propose(conversationId: string, expected: number, input: MutationInput,
    accepted?: (binding: Confirmation) => void) {
    const ready = prepareMutation(input)
    const current = this.local(conversationId)
    if (!ready.ok || !current || ready.value.kind === 'optOut' || ready.value.awb !== current.awb ||
        current.version !== expected || current.contact !== 'ALLOWED' || Date.now() >= this.deadline(current.awb) ||
        this.humanOwned(current.awb) || this.ordinaryConflict(current.awb) ||
        !['CONTACTED', 'COLLECTING', 'AWAITING_CONFIRMATION'].includes(current.workflow)) return deny('PROPOSAL_BLOCKED')
    const request = ready.value
    if (this.io.sandbox && !this.canDispatchSandbox(request)) return deny('SANDBOX_SCOPE_MISMATCH')
    if (this.io.writeGuard && !this.io.writeGuard.matches(request)) return deny('SYNTHETIC_WRITE_SCOPE')
    const deadline = this.deadline(current.awb)
    const admit = () => {
      const fresh = this.local(conversationId)
      return !!fresh && fresh.version === expected && fresh.contact === 'ALLOWED' && Date.now() < deadline &&
        !this.humanOwned(current.awb) && !this.ordinaryConflict(current.awb) && !this.quarantined(current.awb)
    }
    const shipment = await this.ordinaryShipment('proposal', current.awb, deadline, admit)
    if (!shipment.ok) return deny('SHIPMENT_EVIDENCE_REQUIRED')
    if (request.kind === 'paymentMode' && shipment.value.awb === current.awb &&
        shipment.value.status === 'NDR' && shipment.value.opted_out === false && shipment.value.payment_mode === 'prepaid') {
      return deny('ALREADY_PREPAID')
    }
    if (!eligible(request, shipment.value, Date.now())) return deny('SHIPMENT_EVIDENCE_REQUIRED')
    const ownership = { awb: current.awb, status: shipment.value.status, optedOut: shipment.value.opted_out, at: Date.now() }
    let pin: ProposalBody['pin'] = null
    if (request.kind === 'address') {
      const value = JSON.parse(request.body).pincode as string
      const pinEvidence = await this.io.pincode(value, deadline, admit)
      if (!pinEvidence.ok) return { ...deny('SERVICEABILITY_REQUIRED'), pinFailure: 'unavailable' as const }
      if (!pinEvidence.value.valid || !pinEvidence.value.serviceable) return { ...deny('SERVICEABILITY_REQUIRED'), pinFailure: 'unserviceable' as const }
      pin = { value, at: Date.now() }
    }
    const id = crypto.randomUUID()
    let envelope
    try { envelope = await this.seal(`relay:proposal:${id}`, { request, pin, ownership } satisfies ProposalBody) }
    catch { return deny('PROPOSAL_PROTECTION_FAILED') }
    return this.tx(() => {
      const fresh = this.local(conversationId)
      if (!fresh || fresh.version !== expected || fresh.contact !== 'ALLOWED' || Date.now() >= this.deadline(current.awb) || this.quarantined(current.awb) ||
          this.ordinaryConflict(current.awb) || this.humanOwned(current.awb)) return deny('PROPOSAL_STALE')
      const revision = expected + 1
      const created = Date.now()
      const replaced = this.sql.exec("UPDATE action_proposals SET status='SUPERSEDED' WHERE conversation_id=? AND status='ACTIVE'", conversationId)
      if (replaced.rowsWritten) this.event('proposal_superseded', conversationId)
      this.sql.exec(`
        INSERT INTO action_proposals (id,conversation_id,awb,kind,revision,created_at,expires_at,status,envelope)
        VALUES (?,?,?,?,?,?,?,'ACTIVE',?)
      `, id, conversationId, current.awb, request.kind, revision, created, Math.min(created + ttl, deadline), envelope)
      this.sql.exec("UPDATE conversations SET workflow='AWAITING_CONFIRMATION',version=? WHERE id=?", revision, conversationId)
      this.event('proposal_created', conversationId)
      const binding = { tenant: this.io.tenant()!, conversationId, awb: current.awb, proposalId: id, revision }
      accepted?.(binding)
      return { ok: true as const, binding }
    })
  }

  async confirm(binding: Confirmation, accepted?: (commandId: string) => void) {
    const guard = this.io.writeGuard
    if (!this.io.nativeMutation && !this.io.syntheticMutation && !this.io.sandbox && !guard) return deny('MUTATION_TRANSPORT_DISABLED')
    const proposal = this.proposal(binding.proposalId)
    if (!proposal || binding.tenant !== this.io.tenant() || proposal.awb !== binding.awb ||
        proposal.conversation_id !== binding.conversationId || proposal.revision !== binding.revision ||
        (this.local(proposal.conversation_id)?.awb !== binding.awb) ||
        (proposal.status !== 'ACTIVE' && proposal.status !== 'CONSUMED') ||
        (proposal.status === 'ACTIVE' && proposal.expires_at <= Date.now())) {
      if (binding.tenant === this.io.tenant() && this.local(binding.conversationId)) this.event('confirmation_rejected', binding.conversationId)
      return deny('CONFIRMATION_MISMATCH')
    }
    const logicalId = `proposal:${proposal.id}`
    const existing = this.sql.exec<Command>('SELECT * FROM mutation_commands WHERE logical_id=?', logicalId).toArray()[0]
    let body: ProposalBody
    let envelope: string
    const pair = guard?.pair()
    if (guard && !pair) return deny('SYNTHETIC_WRITE_SCOPE')
    const id = pair?.id ?? crypto.randomUUID()
    const key = pair?.key ?? crypto.randomUUID()
    const version = proposal.revision + 1
    try {
      body = await this.open<ProposalBody>(`relay:proposal:${proposal.id}`, proposal.envelope)
      if (this.io.sandbox && !this.canDispatchSandbox(body.request)) return deny('SANDBOX_SCOPE_MISMATCH')
      if (body.request.kind === 'rto' && binding.parcelRefused !== true) return deny('EXPLICIT_REFUSAL_REQUIRED')
      if (existing) {
        const saved = await this.open<CommandBody>(`relay:command:${existing.id}`, existing.envelope)
        if (JSON.stringify(saved.request) !== JSON.stringify(body.request)) return deny('IDENTITY_CONFLICT')
        this.event('command_duplicate', binding.conversationId)
        return { ok: true as const, commandId: existing.id }
      }
      envelope = await this.seal(`relay:command:${id}`, { ...body, key, logicalId, version } satisfies CommandBody)
    } catch { return deny('COMMAND_PROTECTION_FAILED') }

    return this.io.schedule(() => this.tx(() => {
      const fresh = this.proposal(proposal.id)
      if (fresh?.envelope !== proposal.envelope) return deny('IDENTITY_CONFLICT')
      const prior = this.sql.exec<Command>('SELECT * FROM mutation_commands WHERE logical_id=?', logicalId).toArray()[0]
      if (prior) {
        this.event('command_duplicate', binding.conversationId)
        return { ok: true as const, commandId: prior.id }
      }
      const current = this.local(binding.conversationId)
      if (!fresh || fresh.status !== 'ACTIVE' || fresh.expires_at <= Date.now() || !current ||
          current.contact !== 'ALLOWED' || Date.now() >= this.deadline(current.awb) || current.workflow !== 'AWAITING_CONFIRMATION' || current.version !== binding.revision ||
          this.quarantined(binding.awb) || this.humanOwned(binding.awb) || this.ordinaryConflict(binding.awb) ||
          (this.io.sandbox && this.sql.exec("SELECT 1 FROM mutation_commands WHERE awb=? AND kind='reattempt'", binding.awb).toArray().length > 0) ||
          !this.validBusiness(body, Date.now())) {
        this.event('confirmation_rejected', binding.conversationId)
        return deny('CONFIRMATION_STALE')
      }
      if (guard && !guard.confirm(body.request, id, key, current.id, proposal.id)) return deny('SYNTHETIC_WRITE_SCOPE')
      this.insert(id, logicalId, current, version, body.request.kind, envelope, proposal.id)
      this.sql.exec("UPDATE action_proposals SET status='CONSUMED' WHERE id=?", proposal.id)
      this.sql.exec("UPDATE conversations SET workflow='COMMITTING',version=? WHERE id=?", version, current.id)
      this.event('confirmation_accepted', current.id)
      accepted?.(id)
      return { ok: true as const, commandId: id }
    }))
  }

  private insert(id: string, logical: string, current: LocalCase, version: number, kind: PreparedMutation['kind'],
    envelope: string, proposal: string | null) {
    const now = Date.now()
    this.sql.exec(`
      INSERT INTO mutation_commands (id,logical_id,conversation_id,awb,authorized_version,workflow_version,kind,envelope,
        proposal_id,status,next_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,'READY',?,?,?)
    `, id, logical, current.id, current.awb, version, version, kind, envelope, proposal, now, now, now)
    this.event('command_admitted', current.id)
  }

  async present(conversationId: string, proposalId: string) {
    const active = () => {
      const proposal = this.proposal(proposalId)
      const local = this.local(conversationId)
      return proposal && local && proposal.conversation_id === local.id && proposal.awb === local.awb &&
        proposal.status === 'ACTIVE' && proposal.revision === local.version && proposal.expires_at > Date.now() &&
        local.workflow === 'AWAITING_CONFIRMATION' && local.contact === 'ALLOWED' && !this.humanOwned(local.awb) ? proposal : null
    }
    const proposal = active()
    if (!proposal) return null
    try {
      const data = await this.open<ProposalBody>(`relay:proposal:${proposal.id}`, proposal.envelope)
      return active()?.envelope === proposal.envelope ? data.request : null
    } catch { return null }
  }

  async stop(id: string, suppressed?: () => void) {
    return this.io.schedule(() => this.tx(() => {
      const current = this.local(id)
      if (!current) return deny('UNKNOWN_CONVERSATION')
      if (current.contact !== 'SUPPRESSED') {
        this.sql.exec("UPDATE shipments SET contact='SUPPRESSED' WHERE awb=?", current.awb)
        this.sql.exec(`
          UPDATE mutation_commands SET workflow_version=workflow_version+1
          WHERE awb=? AND kind<>'optOut' AND workflow_version=(
            SELECT version FROM conversations WHERE id=mutation_commands.conversation_id
                AND workflow IN ('COMMITTING','WRITE_UNCERTAIN','NEEDS_HUMAN')
          )
        `, current.awb)
        this.sql.exec('UPDATE conversations SET version=version+1 WHERE awb=?', current.awb)
        this.sql.exec("UPDATE action_proposals SET status='SUPERSEDED' WHERE awb=? AND status='ACTIVE'", current.awb)
        this.cancel(current.awb)
        this.io.writeGuard?.closeBeforePost()
        this.event('shipment_suppressed', id)
      }
      const logicalId = `opt-out:${current.awb}`
      if (!this.sql.exec('SELECT 1 FROM mutation_commands WHERE logical_id=?', logicalId).toArray().length) {
        this.sql.exec(
          'INSERT INTO optout_intents (awb,conversation_id,next_at) VALUES (?,?,?) ON CONFLICT(awb) DO NOTHING',
          current.awb, id, Date.now(),
        )
      }
      suppressed?.()
      return { ok: true as const }
    }))
  }

  async takeover(id: string, expected: number) {
    return this.io.schedule(() => this.tx(() => {
      const current = this.local(id)
      if (!current || current.version !== expected || current.workflow === 'HUMAN_OWNED') return deny('TAKEOVER_STALE')
      this.sql.exec("UPDATE conversations SET workflow='HUMAN_OWNED',version=version+1 WHERE id=?", id)
      this.sql.exec("UPDATE action_proposals SET status='SUPERSEDED' WHERE awb=? AND status='ACTIVE'", current.awb)
      this.cancel(current.awb)
      this.io.writeGuard?.closeBeforePost()
      this.event('human_takeover', id)
      return { ok: true as const }
    }))
  }

  private cancel(awb: string) {
    const now = Date.now()
    const cancelled = this.sql.exec<Pick<Command, 'id' | 'conversation_id' | 'workflow_version'>>(`
      UPDATE mutation_commands SET status='CANCELLED_BEFORE_DISPATCH',next_at=NULL,fence=fence+1,updated_at=?
      WHERE awb=? AND kind<>'optOut' AND status='READY' AND attempts=0
      RETURNING id, conversation_id, workflow_version
    `, now, awb).toArray()
    for (const row of cancelled) {
      this.projectWorkflow(row, 'NEEDS_HUMAN')
      this.event('command_cancelled_before_dispatch', row.conversation_id)
    }
    const interrupted = this.sql.exec<{ conversation_id: string }>(`
      UPDATE mutation_commands SET status='WRITE_UNCERTAIN',next_at=?,fence=fence+1,checks=0,evidence=NULL,
        last_error='AUTHORIZATION_BLOCKED',updated_at=?
      WHERE awb=? AND kind<>'optOut' AND status='READY' AND attempts>0 RETURNING conversation_id
    `, now, now, awb).toArray()
    for (const row of interrupted) this.event('replay_revoked_reconcile', row.conversation_id)
  }

  private projectWorkflow(command: Pick<Command, 'id' | 'conversation_id' | 'workflow_version'>, workflow: Workflow) {
    const local = this.local(command.conversation_id)
    if (!local || this.humanOwned(local.awb)) return
    const projected = this.sql.exec<{ version: number }>(`
      UPDATE conversations SET workflow=?,version=version+1
      WHERE id=? AND workflow IN ('COMMITTING','WRITE_UNCERTAIN','NEEDS_HUMAN')
        AND version=? AND workflow<>?
      RETURNING version
    `, workflow, command.conversation_id, command.workflow_version, workflow).toArray()[0]
    if (projected) {
      this.sql.exec('UPDATE mutation_commands SET workflow_version=? WHERE id=?', projected.version, command.id)
    }
  }

  private validBusiness(body: ProposalBody, now: number) {
    if (body.ownership?.awb !== body.request.awb || body.ownership.status !== 'NDR' ||
        body.ownership.optedOut !== false || body.ownership.at + ttl <= now) return false
    if (body.request.kind === 'reattempt') return allowedDate(JSON.parse(body.request.body).date, now)
    if (body.request.kind === 'address') return body.pin !== null &&
      body.pin.value === JSON.parse(body.request.body).pincode && body.pin.at + ttl > now
    return true
  }

  private stillAuthorized(command: Command, body: CommandBody) {
    const current = this.local(command.conversation_id)
    if (!current || current.awb !== command.awb || body.request.awb !== command.awb ||
        body.request.kind !== command.kind || body.logicalId !== command.logical_id || body.version !== command.authorized_version) return false
    if (command.kind === 'optOut') return current.contact === 'SUPPRESSED'
    return Date.now() < this.dispatchDeadline(command) && current.contact === 'ALLOWED' && current.workflow !== 'HUMAN_OWNED' &&
      current.version === command.workflow_version && !this.humanOwned(command.awb) && !this.quarantined(command.awb) &&
      this.validBusiness(body, Date.now()) &&
      this.sql.exec("SELECT 1 FROM action_proposals WHERE id=(SELECT proposal_id FROM mutation_commands WHERE id=?) AND status='CONSUMED' AND expires_at>?",
        command.id, Date.now()).toArray().length > 0
  }

  private matchesSandbox(request: PreparedMutation) {
    const scope = this.io.sandbox
    return scope !== undefined && scope.tenant === this.io.tenant() && request.kind === 'reattempt' &&
      request.awb === scope.request.awb && request.method === scope.request.method &&
      request.path === scope.request.path && request.contentType === scope.request.contentType &&
      request.body === scope.request.body
  }

  private canDispatchSandbox(request: PreparedMutation) {
    return this.io.sandbox?.mode === 'reattempt' && this.matchesSandbox(request)
  }

  async replay(id: string) {
    const command = this.command(id)
    if (!this.io.syntheticMutation || !command) return deny('REPLAY_DISABLED')
    let body
    try { body = await this.open<CommandBody>(`relay:command:${id}`, command.envelope) }
    catch { return deny('COMMAND_PROTECTION_FAILED') }
    return this.io.schedule(() => this.tx(() => {
      const current = this.command(id)
      if (!current || !['WRITE_UNCERTAIN', 'NEEDS_HUMAN'].includes(current.status) ||
          current.attempts !== 1 || current.evidence !== 'ABSENT' || !this.stillAuthorized(current, body)) {
        this.event('replay_denied', command.conversation_id)
        return deny('REPLAY_BLOCKED')
      }
      this.sql.exec("UPDATE mutation_commands SET status='READY',next_at=?,checks=0,updated_at=? WHERE id=?", Date.now(), Date.now(), id)
      this.event('replay_authorized', command.conversation_id)
      return { ok: true as const }
    }))
  }

  async sandboxReplay(id: string) {
    const scope = this.io.sandbox
    const command = this.command(id)
    if (scope?.mode !== 'replay' || scope.commandId !== id || !command ||
        command.attempts !== 1 || !['OBSERVED', 'VERIFIED'].includes(command.status)) return deny('SANDBOX_REPLAY_BLOCKED')
    let data: CommandBody
    try { data = await this.open<CommandBody>(`relay:command:${id}`, command.envelope) }
    catch { return deny('COMMAND_PROTECTION_FAILED') }
    if (!this.matchesSandbox(data.request) || data.logicalId !== command.logical_id ||
        data.version !== command.authorized_version || data.request.awb !== command.awb) return deny('SANDBOX_SCOPE_MISMATCH')

    const before = await this.io.shipment(command.awb)
    if (!before.ok || !effectMatches(data.request, before.value) || before.value.opted_out !== false) {
      return deny('SANDBOX_REPLAY_EVIDENCE_REQUIRED')
    }
    const credential = await this.io.credential()
    if (!credential) return deny('CREDENTIAL_UNAVAILABLE')
    const rate = this.io.rate()
    const url = mutationUrl(data.request)
    const signal = AbortSignal.timeout(2_000)
    const claim = this.tx(() => {
      const current = this.command(id)
      const conversation = this.local(command.conversation_id)
      const prior = this.sql.exec("SELECT 1 FROM events WHERE kind='sandbox_replay_claimed' AND conversation_id=?",
        command.conversation_id).toArray().length > 0
      if (!current || current.envelope !== command.envelope || current.attempts !== 1 ||
          current.status !== command.status || current.fence !== command.fence || !conversation ||
          conversation.contact !== 'ALLOWED' || conversation.workflow === 'HUMAN_OWNED' ||
          conversation.version !== current.workflow_version || this.humanOwned(command.awb) || this.quarantined(command.awb) ||
          prior || signal.aborted) return deny('SANDBOX_REPLAY_BLOCKED')
      const reserved = rate.reserve()
      if (!reserved.allowed) return deny('SANDBOX_REPLAY_DEFERRED')
      this.event('sandbox_replay_claimed', command.conversation_id)
      return { ok: true as const, reservedAt: Date.now(), consume: reserved.consume }
    })
    if (!claim.ok) return claim
    if (!hasFreshReservation(claim.reservedAt, Date.now()) || signal.aborted) return deny('SANDBOX_REPLAY_RESERVATION_EXPIRED')
    const outcome = await sendMutation(scope.send, url, credential, data.request, data.key, rate, signal, claim.consume)
    const after = await this.io.shipment(command.awb)
    const comparison = !after.ok ? { available: false as const, code: after.code } : {
      available: true as const,
      exactAppointment: effectMatches(data.request, after.value),
      sameStatus: after.value.status === before.value.status,
      sameOptOut: after.value.opted_out === before.value.opted_out,
      sameTimeline: JSON.stringify(after.value.timeline) === JSON.stringify(before.value.timeline),
      timelineBefore: before.value.timeline.length,
      timelineAfter: after.value.timeline.length,
    }
    this.event('sandbox_replay_checked', command.conversation_id)
    return { ok: true as const, outcome, comparison, command: this.status(id) }
  }

  private observed(grant: OperatorGrant, binding: ObservedBinding) {
    if (!binding || grant.expiresAt <= Date.now() || binding.tenant !== grant.tenant || binding.tenant !== this.io.tenant()) return
    const command = this.command(binding.commandId)
    if (!command || command.awb !== binding.awb || command.kind === 'optOut' || command.status !== 'OBSERVED' ||
        command.evidence !== 'OBSERVED' || command.attempts < 1 || command.next_at !== null || command.lock_released ||
        command.fence !== binding.fence || !command.baseline) return
    const current = this.local(command.conversation_id)
    if (current?.awb === command.awb && current.version === binding.version) return command
  }

  async reviewObserved(grant: OperatorGrant, binding: ObservedBinding) {
    const command = this.observed(grant, binding)
    if (!command) return deny('OBSERVED_CONTEXT_MISMATCH')
    const observedAt = Date.now()
    const evidenceId = crypto.randomUUID()
    const latest = () => this.sql.exec<{ id: string; evidence: string; created_at: number }>(
      'SELECT id,evidence,created_at FROM observed_reviews WHERE command_id=? ORDER BY rowid DESC LIMIT 1', command.id,
    ).toArray()[0]
    const previous = latest()
    if (previous?.evidence === 'PENDING' && observedAt - previous.created_at < 6_000) return deny('REVIEW_IN_PROGRESS')
    const admitReview = () => latest()?.id === evidenceId && !!this.observed(grant, binding) && Date.now() < observedAt + 6_000
    this.sql.exec('INSERT INTO observed_reviews VALUES (?,?,?,?,?,?,?,?)', evidenceId, command.id, grant.actor,
      binding.version, binding.fence, observedAt, 'PENDING', '')
    let evidence: ReturnType<typeof reconcile>
    let envelope: string
    try {
      const data = await this.open<CommandBody>(`relay:command:${command.id}`, command.envelope)
      const before = await this.open<ReturnType<typeof baseline>>(`relay:baseline:${command.id}`, command.baseline!)
      if (data.request.awb !== command.awb || data.request.kind !== command.kind || data.logicalId !== command.logical_id ||
          data.version !== command.authorized_version) return deny('COMMAND_CONTEXT')
      const read = await this.io.shipment(command.awb, Math.min(grant.expiresAt, observedAt + 6_000), admitReview)
      if (!read.ok) return deny('REVIEW_READ_UNAVAILABLE')
      evidence = reconcile(data.request, data.key, before, read.value)
      envelope = await this.seal(`relay:observed-review:${evidenceId}`, {
        commandId: command.id, evidence, status: read.value.status, matched: effectMatches(data.request, read.value),
        timelineCount: read.value.timeline.length, observedAt,
      })
    } catch { return deny('REVIEW_EVIDENCE_UNAVAILABLE') }
    return this.tx(() => {
      if (!admitReview()) return deny('OBSERVED_CONTEXT_MISMATCH')
      this.sql.exec('UPDATE observed_reviews SET evidence=?,envelope=? WHERE id=?', evidence, envelope, evidenceId)
      return { ok: true as const, evidenceId, evidence, observedAt, releaseEligible: evidence === 'OBSERVED' || evidence === 'ATTRIBUTED' }
    })
  }

  async resolveObserved(grant: OperatorGrant, input: ObservedResolution) {
    if (!input || !['ACKNOWLEDGE_AND_RETAIN_LOCK', 'AUTHORIZE_LOCK_RELEASE'].includes(input.disposition) ||
        typeof input.reason !== 'string' || input.reason.trim().length < 12 || input.reason.length > 2048 ||
        typeof input.evidenceRef !== 'string' || !input.evidenceRef) return deny('RESOLUTION_INVALID')
    const command = this.observed(grant, input)
    if (!command) return deny('OBSERVED_CONTEXT_MISMATCH')
    const id = crypto.randomUUID()
    let reason
    try { reason = await this.seal(`relay:observed-resolution:${id}`, input.reason.trim()) }
    catch { return deny('RESOLUTION_PROTECTION_FAILED') }
    return this.tx(() => {
      if (!this.observed(grant, input)) return deny('OBSERVED_CONTEXT_MISMATCH')
      const release = input.disposition === 'AUTHORIZE_LOCK_RELEASE'
      const now = Date.now()
      // Acknowledgment can reference the durable original OBSERVED record. Release requires a distinct,
      // recent independent read-back performed under the same operator and exact versions.
      const review = this.sql.exec<{ evidence: string; created_at: number }>(`
        SELECT evidence,created_at FROM observed_reviews WHERE id=? AND command_id=? AND actor=? AND case_version=? AND command_fence=?
          AND NOT EXISTS (SELECT 1 FROM observed_reviews newer WHERE newer.command_id=observed_reviews.command_id
            AND newer.rowid>observed_reviews.rowid)
      `, input.evidenceRef, command.id, grant.actor, input.version, input.fence).toArray()[0]
      if (release ? !review || review.created_at > now || review.created_at + 60_000 <= now ||
          !['OBSERVED', 'ATTRIBUTED'].includes(review.evidence) : !review && input.evidenceRef !== command.id) {
        return deny('RESOLUTION_EVIDENCE_REQUIRED')
      }
      if (this.sql.exec('SELECT 1 FROM observed_resolutions WHERE command_id=? AND disposition=?', command.id, input.disposition).toArray().length) {
        return deny('RESOLUTION_DUPLICATE')
      }
      this.sql.exec('INSERT INTO observed_resolutions VALUES (?,?,?,?,?,?,?,?,?)', id, command.id, grant.actor,
        input.version, input.fence, now, input.disposition, input.evidenceRef, reason)
      if (release) {
        this.sql.exec('UPDATE mutation_commands SET lock_released=1 WHERE id=?', command.id)
        this.sql.exec("UPDATE action_proposals SET status='SUPERSEDED' WHERE awb=? AND status='ACTIVE'", command.awb)
        this.sql.exec('UPDATE conversations SET version=version+1 WHERE awb=?', command.awb)
      } else {
        this.sql.exec('UPDATE conversations SET version=version+1 WHERE id=?', command.conversation_id)
      }
      this.event(release ? 'observed_lock_released' : 'observed_acknowledged', command.conversation_id)
      return { ok: true as const, resolutionId: id, lockReleased: release }
    })
  }

  status(id: string) {
    const row = this.command(id)
    return row ? { status: row.status, attempts: row.attempts, evidence: row.evidence, nextAt: row.next_at, fence: row.fence, lockReleased: row.lock_released === 1 } : null
  }

  private finish(command: Command, status: string, next: number | null, evidence: string | null = null, error: string | null = null) {
    this.tx(() => {
      const result = this.sql.exec<Pick<Command, 'id' | 'conversation_id' | 'workflow_version'>>(`
        UPDATE mutation_commands SET status=?,next_at=?,evidence=?,last_error=?,updated_at=? WHERE id=? AND fence=? AND next_at>?
        RETURNING id, conversation_id, workflow_version
      `, status, next, evidence, error, Date.now(), command.id, command.fence, Date.now()).toArray()[0]
      if (!result) return
      this.event(`command_${status.toLowerCase()}`, command.conversation_id)
      const workflows: Record<string, Workflow> = {
        VERIFIED: command.kind === 'rto' ? 'CLOSED_REFUSAL' : 'VERIFIED_RESOLVED', RESPONSE_UNVERIFIED: 'WRITE_UNCERTAIN',
        WRITE_UNCERTAIN: 'WRITE_UNCERTAIN', NEEDS_HUMAN: 'NEEDS_HUMAN', OBSERVED: 'NEEDS_HUMAN',
        CANCELLED_BEFORE_DISPATCH: 'NEEDS_HUMAN',
      }
      const workflow = workflows[status]
      if (workflow && command.kind !== 'optOut') {
        this.projectWorkflow(result, workflow)
      }
    })
  }

  private async materializeOptOut() {
    const intent = this.sql.exec<{ awb: string; conversation_id: string; attempts: number }>(
      'SELECT * FROM optout_intents WHERE next_at<=? ORDER BY next_at LIMIT 1', Date.now(),
    ).toArray()[0]
    if (!intent) return
    const request = prepareMutation({ kind: 'optOut', awb: intent.awb, body: {} })
    const current = this.local(intent.conversation_id)
    if (!request.ok || !current) {
      this.tx(() => {
        this.sql.exec('UPDATE optout_intents SET next_at=NULL WHERE awb=?', intent.awb)
        this.event('optout_needs_human', intent.conversation_id)
      })
      return
    }
    const id = crypto.randomUUID()
    const logicalId = `opt-out:${intent.awb}`
    let envelope
    try {
      envelope = await this.seal(`relay:command:${id}`, {
        request: request.value, pin: null, ownership: null, key: crypto.randomUUID(), logicalId, version: current.version,
      } satisfies CommandBody)
    } catch {
      this.tx(() => {
        const exhausted = intent.attempts + 1 >= maxChecks
        this.sql.exec('UPDATE optout_intents SET attempts=attempts+1,next_at=? WHERE awb=? AND attempts=?',
          exhausted ? null : Date.now() + 1_000, intent.awb, intent.attempts)
        if (exhausted) this.event('optout_needs_human', current.id)
      })
      return
    }
    this.tx(() => {
      if (!this.sql.exec('DELETE FROM optout_intents WHERE awb=?', intent.awb).rowsWritten) return
      this.insert(id, logicalId, current, current.version, 'optOut', envelope, null)
    })
  }

  async step() {
    const sandbox = this.io.sandbox
    const guard = this.io.writeGuard
    const fetcher = this.io.syntheticMutation ?? sandbox?.send ?? this.io.nativeMutation
    const guardedId = guard?.pair()?.id
    if (!fetcher && !guardedId) return
    if (this.io.syntheticMutation || this.io.nativeMutation) await this.materializeOptOut()
    const now = Date.now()
    const command = this.sql.exec<Command>(`
      UPDATE mutation_commands SET fence=fence+1,next_at=?
      WHERE id=(SELECT id FROM mutation_commands WHERE next_at<=? AND (? IS NULL OR (awb=? AND kind='reattempt'))
        AND (? IS NULL OR id=?)
        ORDER BY CASE WHEN status='READY' THEN 1 ELSE 0 END,next_at,id LIMIT 1) RETURNING *
    `, now + lease, now, sandbox?.request.awb ?? null, sandbox?.request.awb ?? null,
      guardedId ?? null, guardedId ?? null).toArray()[0]
    if (!command) return
    if (command.status === 'READY' && command.kind !== 'optOut' && now >= this.dispatchDeadline(command)) {
      this.blockDispatch(command, 'RECOVERY_DEADLINE')
      return
    }
    if (command.status !== 'READY' && now >= (command.reconcile_until ?? command.created_at + commandLifetime)) {
      this.finish(command, 'NEEDS_HUMAN', null, command.evidence, 'RECONCILIATION_DEADLINE')
      return
    }
    if (command.kind === 'optOut' && command.status === 'READY' && now >= command.created_at + commandLifetime) {
      this.blockDispatch(command, 'OPTOUT_DEADLINE')
      return
    }
    let data: CommandBody
    try { data = await this.open<CommandBody>(`relay:command:${command.id}`, command.envelope) }
    catch {
      this.finish(command, 'NEEDS_HUMAN', null, null, 'COMMAND_INTEGRITY')
      return
    }
    if (data.logicalId !== command.logical_id || data.version !== command.authorized_version ||
        data.request.kind !== command.kind || data.request.awb !== command.awb) {
      this.finish(command, 'NEEDS_HUMAN', null, null, 'COMMAND_CONTEXT')
      return
    }
    if (command.status !== 'READY') {
      if (command.status === 'DISPATCHING') {
        guard?.interruptedPost()
        this.finish(command, 'WRITE_UNCERTAIN', now, null, 'INTERRUPTED_DISPATCH')
        return
      }
      await this.verify(command, data)
      return
    }
    if (sandbox && (!this.canDispatchSandbox(data.request) || command.attempts !== 0)) {
      this.blockDispatch(command, 'SANDBOX_SCOPE_MISMATCH')
      return
    }
    await this.dispatch(command, data, fetcher)
  }

  private async ordinaryShipment(stage: 'proposal' | 'preflight', awb: string, deadline: number, current: () => boolean, fence?: number) {
    if (!this.io.writeGuard) return this.io.shipment(awb, deadline, current)
    const credential = await this.io.credential()
    const value = credential && await this.io.writeGuard.shipment(stage, awb, credential, { deadline, current, fence })
    return value ? { ok: true as const, value } : failure('shipment', 'INVALID_RESPONSE')
  }

  private async dispatch(command: Command, data: CommandBody, fetcher?: typeof fetch) {
    if (!this.stillAuthorized(command, data)) {
      this.blockDispatch(command, 'AUTHORIZATION_BLOCKED')
      return
    }
    const deadline = Math.min(command.next_at ?? 0, command.kind === 'optOut' ? command.created_at + commandLifetime : this.dispatchDeadline(command))
    const admit = () => {
      const current = this.command(command.id)
      return !!current && current.status === 'READY' && current.fence === command.fence &&
        current.next_at === command.next_at && Date.now() < deadline && this.stillAuthorized(current, data)
    }
    const before = await this.ordinaryShipment('preflight', command.awb, deadline, admit, command.fence)
    if (!before.ok) {
      if (this.io.writeGuard) {
        this.blockDispatch(command, 'SCOPED_PREFLIGHT_FAILED')
        return
      }
      if (this.quotaDeferred(before)) {
        this.deferCheck(command, before.retryAt)
        return
      }
      this.retryCheck(command, command.attempts ? 'WRITE_UNCERTAIN' : 'READY',
        command.attempts ? 'READ_UNAVAILABLE' : null, before.retryAt)
      return
    }
    if (command.attempts) {
      const original = await this.readBaseline(command)
      if (!original) return
      const evidence = reconcile(data.request, data.key, original, before.value)
      if (evidence !== 'ABSENT') {
        this.recordEvidence(command, evidence)
        return
      }
    }
    if (!eligible(data.request, before.value, Date.now())) {
      this.blockDispatch(command, 'SHIPMENT_INELIGIBLE')
      return
    }
    let url: URL
    let original: string
    try {
      url = mutationUrl(data.request)
      const observation = this.io.writeGuard ? { ...before.value, timeline: [] } : before.value
      const baselineValue = baseline(data.request, observation)
      if (this.io.writeGuard) baselineValue.receiptsComplete = false
      original = command.baseline ?? await this.seal(`relay:baseline:${command.id}`, baselineValue)
    } catch {
      this.finish(command, 'NEEDS_HUMAN', null, null, 'COMMAND_INTEGRITY')
      return
    }
    const credential = await this.io.credential()
    if (!credential) {
      this.finish(command, 'NEEDS_HUMAN', null, null, 'CREDENTIAL_UNAVAILABLE')
      return
    }
    if (this.io.writeGuard) {
      await this.dispatchScoped(this.io.writeGuard, command, data, original, credential, deadline)
      return
    }
    if (!fetcher) return
    let rate: RateBudget
    try { rate = this.io.rate() }
    catch {
      this.finish(command, 'NEEDS_HUMAN', null, null, 'RATE_CONFIGURATION')
      return
    }
    const signal = AbortSignal.timeout(2_000)
    const dispatch = this.tx(() => {
      const current = this.command(command.id)
      if (!current || current.status !== 'READY' || current.fence !== command.fence || current.next_at !== command.next_at) return false
      if (Date.now() >= (current.next_at ?? 0) || !this.stillAuthorized(current, data)) {
        this.blockDispatch(current, 'AUTHORIZATION_BLOCKED')
        return false
      }
      const reservedAt = Date.now()
      const reserved = rate.reserve()
      if (!reserved.allowed) {
        this.deferCheck(current, reserved.retryAt)
        return false
      }
      this.sql.exec(`UPDATE mutation_commands SET status='DISPATCHING',baseline=?,attempts=attempts+1,checks=0,
        next_at=?,updated_at=?,reconcile_until=? WHERE id=?`, original, Date.now() + lease, Date.now(),
        Math.max(current.reconcile_until ?? 0, current.created_at + commandLifetime, Date.now() + lateReconciliationMs), current.id)
      this.event('command_dispatch_intent', current.conversation_id)
      return { reservedAt, consume: reserved.consume }
    })
    if (dispatch === false) return
    if (!hasFreshReservation(dispatch.reservedAt, Date.now()) || signal.aborted) {
      this.finish(command, 'WRITE_UNCERTAIN', Date.now(), null, 'STALE_RESERVATION')
      return
    }
    const outcome = await sendMutation(fetcher, url, credential, data.request, data.key, rate, signal, () => {
      const current = this.command(command.id)
      return !!current && current.status === 'DISPATCHING' && current.fence === command.fence &&
        Date.now() < (current.next_at ?? 0) && this.stillAuthorized(current, data) && dispatch.consume() &&
        this.dispatchStillWithinDeadline(current)
    })
    this.finish(command, outcome.kind === 'response_unverified' ? 'RESPONSE_UNVERIFIED' : 'WRITE_UNCERTAIN',
      Date.now(), null, outcome.kind)
  }

  private async dispatchScoped(guard: SyntheticWriteGuard, command: Command, data: CommandBody,
    original: string, credential: string, deadline: number) {
    const current = () => {
      const row = this.command(command.id)
      return !!row && row.fence === command.fence && (row.status === 'READY' || row.status === 'DISPATCHING') &&
        Date.now() < (row.next_at ?? 0) && this.stillAuthorized(row, data)
    }
    const resultCurrent = () => {
      const row = this.command(command.id)
      return !!row && row.status === 'DISPATCHING' && row.fence === command.fence && Date.now() < (row.next_at ?? 0)
    }
    const outcome = await guard.post(data.request, command.id, data.key, credential, { deadline, current, resultCurrent, fence: command.fence, claim: () => {
      if (!current()) return false
      const now = Date.now()
      const changed = this.sql.exec(`UPDATE mutation_commands SET status='DISPATCHING', baseline=?, attempts=1, checks=0,
        next_at=?, updated_at=?, reconcile_until=? WHERE id=? AND status='READY' AND attempts=0 AND fence=? AND next_at=? RETURNING id`,
      original, now + lease, now, Math.max(command.created_at + commandLifetime, now + lateReconciliationMs),
      command.id, command.fence, command.next_at).toArray().length === 1
      if (changed) this.event('command_dispatch_intent', command.conversation_id)
      return changed
    } })
    const row = this.command(command.id)
    if (row?.status === 'READY') {
      guard.closeBeforePost()
      this.blockDispatch(command, 'SCOPED_POST_DENIED')
      return
    }
    this.finish(command, outcome.kind === 'response_unverified' ? 'RESPONSE_UNVERIFIED' : 'WRITE_UNCERTAIN',
      Date.now() + pollDelay, null, outcome.kind)
  }

  private blockDispatch(command: Command, reason: string) {
    this.finish(command, command.attempts ? 'WRITE_UNCERTAIN' : 'CANCELLED_BEFORE_DISPATCH',
      command.attempts ? Date.now() : null, null, reason)
  }

  private async readBaseline(command: Command) {
    try {
      if (!command.baseline) throw new Error('Missing baseline')
      return await this.open<ReturnType<typeof baseline>>(`relay:baseline:${command.id}`, command.baseline)
    } catch {
      this.finish(command, 'NEEDS_HUMAN', null, null, 'BASELINE_INTEGRITY')
      return undefined
    }
  }

  private async verify(command: Command, data: CommandBody) {
    const before = await this.readBaseline(command)
    if (!before) return
    if (this.io.writeGuard) {
      const credential = await this.io.credential()
      const deadline = Math.min(command.next_at ?? 0, command.reconcile_until ?? 0)
      const current = () => {
        const row = this.command(command.id)
        return !!row && row.fence === command.fence && row.status === command.status && Date.now() < deadline
      }
      const evidence = credential ? await this.io.writeGuard.readback(data.request, command.id, data.key, credential,
        { deadline, current, fence: command.fence }, (outcome) => this.recordEvidence(command, outcome)) : 'CONFLICT'
      if (!evidence) return
      if (typeof evidence === 'object') {
        this.deferCheck(command, evidence.retryAt)
        return
      }
      if (evidence === 'STOPPED') {
        this.finish(command, 'NEEDS_HUMAN', null, command.evidence, 'SCOPED_READBACK_STOPPED')
        return
      }
      this.recordEvidence(command, evidence)
      return
    }
    const shipment = await this.io.shipment(data.request.awb, Math.min(command.next_at ?? 0, command.reconcile_until ?? command.created_at + commandLifetime))
    if (!shipment.ok && this.quotaDeferred(shipment)) {
      this.deferCheck(command, shipment.retryAt)
      return
    }
    this.event('reconciliation_attempted', command.conversation_id)
    const evidence = shipment.ok ? reconcile(data.request, data.key, before, shipment.value) : 'READ_UNAVAILABLE'
    this.recordEvidence(command, evidence, shipment.ok ? undefined : shipment.retryAt)
  }

  private recordEvidence(command: Command, evidence: ReturnType<typeof reconcile> | 'READ_UNAVAILABLE', retryAt?: number) {
    if (evidence === 'ATTRIBUTED') this.finish(command, 'VERIFIED', null, evidence)
    else if (evidence === 'OBSERVED') this.finish(command, 'OBSERVED', null, evidence)
    else if (evidence === 'CONFLICT') this.finish(command, 'NEEDS_HUMAN', null, evidence)
    else this.retryCheck(command, 'WRITE_UNCERTAIN', evidence, retryAt)
  }

  private retryCheck(command: Command, pending: string, evidence: string | null, retryAt?: number) {
    this.tx(() => {
      const changed = this.sql.exec('UPDATE mutation_commands SET checks=checks+1 WHERE id=? AND fence=? AND next_at>?', command.id, command.fence, Date.now())
      if (!changed.rowsWritten) return
      const exhausted = command.checks + 1 >= maxChecks
      this.finish(command, exhausted ? 'NEEDS_HUMAN' : pending,
        exhausted ? null : this.nextCheckAt(command, retryAt), evidence)
    })
  }

  private quotaDeferred(result: TmsFailure) {
    return (result.code === 'DEFERRED' && result.dispatch === 'not_dispatched') ||
      ((result.code === 'DEFERRED' || result.code === 'RATE_LIMITED') && result.status === 429)
  }

  private nextCheckAt(command: Command, retryAt?: number) {
    const cutoff = command.status === 'READY' && !command.attempts
      ? (command.kind === 'optOut' ? command.created_at + commandLifetime : this.dispatchDeadline(command))
      : command.reconcile_until ?? command.created_at + commandLifetime
    return Math.min(cutoff, Math.max(Date.now() + pollDelay, retryAt ?? 0))
  }

  private deferCheck(command: Command, retryAt?: number) {
    this.sql.exec('UPDATE mutation_commands SET next_at=? WHERE id=? AND fence=? AND next_at>?',
      this.nextCheckAt(command, retryAt), command.id, command.fence, Date.now())
  }
}
