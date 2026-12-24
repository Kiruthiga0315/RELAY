import { interpret } from '../ai/interpreter'
import { deliveryDate } from '../ai/calendar'
import type { Candidate } from '../ai/contracts'
import { languageOf, localInterpretation } from '../ai/local'
import type { CommandJournal } from '../commands/journal'
import type { Workflow } from '../commands/policy'
import { readRequest, type MutationInput } from '../tms/contracts'
import {
  isDirectStop, isMixedStop, localeFor, locales, parseAddressText, reasonCategory, turnRequest, voiceDirective,
  type Action, type Address, type Locale, type Reason, type Turn,
} from './contracts'
import { commandReply, opening, render, slotLabel, type Reply } from './responses'

type Case = {
  id: string; awb: string; workflow: Workflow; version: number
  contact: 'ALLOWED' | 'SUPPRESSED'; voice: 'UNKNOWN' | 'ALLOWED' | 'SUPPRESSED'
}
type Session = {
  id: string; awb: string; locale: Locale; reason: Reason; revision: number; script: Candidate['script']
  draft: string; proposal_id: string | null; command_id: string | null
  reminder_at: number | null; close_at: number | null; escalation: string | null; unclear_count: number
}
type Draft = { action?: Action; date?: string; slot?: 'morning' | 'afternoon' | 'evening' }
type StoredTurn = { message_id: string; locale: Locale; reply: Reply | 'suppressed' | null; proposal_id: string | null; created_at?: number }
type Binding = Parameters<CommandJournal['confirm']>[0]
type ResultCode = 'INVALID' | 'NOT_FOUND' | 'INELIGIBLE' | 'PROVIDER_UNAVAILABLE' | 'BUSY' | 'STALE' | 'INTERLEAVED'
type Ports = {
  storage: DurableObjectStorage
  tenant: () => string | undefined
  getCase: (id: string) => Case | null
  createCase: (id: string, awb: string) => Case | null
  updateWorkflow: (id: string, expected: number, state: Workflow) => { applied: boolean }
  journal: Pick<CommandJournal, 'propose' | 'confirm' | 'status' | 'stop' | 'present' | 'takeover'>
  admit: (awb: string) => Promise<
    { ok: true; reason?: string } |
    { ok: false; code: 'INELIGIBLE' | 'PROVIDER_UNAVAILABLE' }>
  wake: <T>(at: number, commit: () => T) => Promise<T>
}

type PublicProposal = { id: string; kind: Action; revision: number; expires_at: number }
type View = ReturnType<typeof deny> | {
  ok: true
  conversation: {
    id: string; revision: number; workflowRevision: number; workflow: Workflow; contact: Case['contact']; voice: Case['voice']
    ownership: 'human' | 'automation'; locale: Locale; reason: Reason; deadline: number; proposal: PublicProposal | null
    command: ({ id: string; kind: Action } & NonNullable<ReturnType<CommandJournal['status']>>) | null
    optOut: { id: string; status: string } | null
    escalation: { reason: string; commandId: string | null } | null
  }
  messages: { id: string; text: string; at?: number; proposalId?: string }[]
  customerDraft?: Draft
}

const reminderDelayMs = 120_000
const activeWorkflows = new Set<Workflow>(['NEW', 'CONTACTED', 'COLLECTING', 'AWAITING_CONFIRMATION'])
const proposalReplies: Record<Action, Reply> = {
  reattempt: 'confirmDate', address: 'confirmAddress', paymentMode: 'confirmPayment', rto: 'confirmRto',
}
const candidateActions = { reattempt: 'reschedule', address: 'address_correction', paymentMode: 'payment_interest', rto: 'parcel_refusal' } as const
const deny = (code: ResultCode) => ({ ok: false as const, code })
const readDraft = (state: Session) => JSON.parse(state.draft) as Draft

export class ConversationOrchestrator {
  private busy = new Set<string>()
  constructor(private io: Ports) {}

  private get sql() { return this.io.storage.sql }
  private tx<T>(fn: () => T) { return this.io.storage.transactionSync(fn) }
  private session(id: string) { return this.sql.exec<Session>('SELECT * FROM recovery_conversations WHERE id=?', id).toArray()[0] }
  private byShipment(awb: string) { return this.sql.exec<Session>('SELECT * FROM recovery_conversations WHERE awb=?', awb).toArray()[0] }
  private deadline(awb: string) {
    return this.sql.exec<{ deadline: number }>('SELECT deadline FROM recovery_windows WHERE awb=?', awb).toArray()[0]?.deadline ?? 0
  }

  private owned(awb: string) {
    return this.sql.exec("SELECT 1 FROM conversations WHERE awb=? AND workflow='HUMAN_OWNED' LIMIT 1", awb).toArray().length > 0
  }

  private priorCommand(state: Session) {
    const row = this.sql.exec<{ id: string; kind: Action }>(
      'SELECT id,kind FROM mutation_commands WHERE conversation_id=? AND id=? AND kind<>\'optOut\'', state.id, state.command_id,
    ).toArray()[0]
    const status = row && this.io.journal.status(row.id)
    return row && status ? { ...row, ...status } : null
  }

  private activeProposal(state: Session, current: Case) {
    if (current.contact !== 'ALLOWED' || current.workflow !== 'AWAITING_CONFIRMATION' || this.owned(current.awb)) return null
    return this.sql.exec<{ id: string; kind: Action; revision: number; expires_at: number }>(`
      SELECT id,kind,revision,expires_at FROM action_proposals
      WHERE id=? AND conversation_id=? AND awb=? AND revision=? AND status='ACTIVE' AND expires_at>?
    `, state.proposal_id, state.id, state.awb, current.version, Date.now()).toArray()[0] ?? null
  }

  private stored(id: string, message: string) {
    return this.sql.exec<StoredTurn>(
      'SELECT message_id,locale,reply,proposal_id FROM recovery_turns WHERE conversation_id=? AND message_id=?', id, message,
    ).toArray()[0]
  }

  private store(id: string, message: string, locale: Locale, reply: StoredTurn['reply'], proposal: string | null = null) {
    this.sql.exec(`
      INSERT INTO recovery_turns VALUES (?,?,?,?,?,?)
      ON CONFLICT(conversation_id,message_id) DO UPDATE SET locale=excluded.locale,reply=excluded.reply,proposal_id=excluded.proposal_id
    `, id, message, locale, reply, proposal, Date.now())
  }

  private async view(id: string, turns: StoredTurn[], customer?: { locale: Locale; acknowledged: Set<string> }): Promise<View> {
    const state = this.session(id)
    const current = state && this.io.getCase(id)
    if (!state || !current) return deny('NOT_FOUND')
    const proposal = this.activeProposal(state, current)
    const messages: { id: string; text: string; at?: number; proposalId?: string }[] = []
    const command = this.priorCommand(state)
    const optOut = this.sql.exec<{ id: string; status: string }>(
      "SELECT id,status FROM mutation_commands WHERE awb=? AND kind='optOut' AND logical_id=?",
      state.awb, `opt-out:${state.awb}`,
    ).toArray()[0] ?? null
    const effectiveOwnership = this.owned(current.awb)
    const deadline = this.deadline(state.awb)
    if (current.contact === 'ALLOWED' && !effectiveOwnership || customer) {
      for (const turn of turns) {
        if (!turn.reply || turn.reply === 'suppressed') continue
        if ((current.contact !== 'ALLOWED' || effectiveOwnership) &&
            (!customer?.acknowledged.has(`${id}:${turn.message_id}`) || !['@open', '@reminder'].includes(turn.message_id))) continue
        if (state.escalation === 'ABUSE' && turn.reply !== 'abuse') continue
        if ((turn.reply === 'voiceAllowedText' || turn.reply === 'voiceAllowedChoice') &&
            (current.voice !== 'ALLOWED' || !activeWorkflows.has(current.workflow) || Date.now() >= deadline)) continue
        if (turn.message_id === '@reminder' && (Date.now() >= deadline || !activeWorkflows.has(current.workflow) ||
            this.sql.exec("SELECT 1 FROM recovery_turns WHERE conversation_id=? AND message_id NOT LIKE '@%' LIMIT 1", id).toArray().length)) continue
        if (turn.message_id === '@open' && !customer?.acknowledged.has(`${id}:${turn.message_id}`) &&
            (Date.now() >= deadline || !activeWorkflows.has(current.workflow))) continue
        const locale = customer?.locale ?? turn.locale
        let text = render(locale, turn.reply)
        if (turn.proposal_id && Object.values(proposalReplies).includes(turn.reply)) {
          if (!proposal || proposal.id !== turn.proposal_id) continue
          const request = await this.io.journal.present(id, proposal.id)
          const fresh = this.io.getCase(id)
          if (!request || !fresh || fresh.contact !== 'ALLOWED' || fresh.version !== current.version || this.owned(state.awb)) {
            return this.view(id, [])
          }
          if (request.kind === 'reattempt') {
            const { date, slot: value } = JSON.parse(request.body) as { date: string; slot: NonNullable<Draft['slot']> }
            text += ` ${date} · ${slotLabel(locale, value)}`
          }
          if (request.kind === 'address') {
            const { line1, landmark, city, pincode } = JSON.parse(request.body) as Address
            text += ` ${line1}, ${landmark}, ${city}, ${pincode}`
          }
        }
        messages.push({ id: `${id}:${turn.message_id}`, text, ...(customer ? {
          at: turn.created_at,
          ...(turn.proposal_id && Object.values(proposalReplies).includes(turn.reply) ? { proposalId: turn.proposal_id } : {}),
        } : {}) })
      }
    }
    const escalation = state.escalation ?? (command && (
      command.status === 'OBSERVED' || command.status === 'NEEDS_HUMAN' || command.status === 'WRITE_UNCERTAIN' || command.status === 'CANCELLED_BEFORE_DISPATCH'
    ) ? command.status : null)
    return { ok: true as const, conversation: {
      id, revision: state.revision, workflowRevision: current.version, workflow: current.workflow,
      contact: current.contact, voice: current.voice, ownership: effectiveOwnership ? 'human' as const : 'automation' as const,
      locale: state.locale, reason: state.reason, deadline, proposal, command, optOut,
      escalation: escalation ? { reason: escalation, commandId: command?.id ?? null } : null,
    }, messages, ...(customer ? { customerDraft: readDraft(state) } : {}) }
  }

  async start(awb: string, locale: Locale = 'en') {
    if (!readRequest.safeParse({ operation: 'shipment', awb }).success || !locales.includes(locale)) return deny('INVALID')
    const known = this.byShipment(awb)
    if (known) return this.retrieve(known.id, true)
    if (this.owned(awb) || this.sql.exec("SELECT 1 FROM shipments WHERE awb=? AND contact='SUPPRESSED'", awb).toArray().length) return deny('INELIGIBLE')
    // Native or synthetic provider access is supplied by the already bound tenant coordinator.
    const admitted = await this.io.admit(awb)
    if (!admitted.ok) return deny(admitted.code)
    const id = await this.io.wake(Math.min(Date.now() + reminderDelayMs, this.deadline(awb) || Infinity), () => this.tx(() => {
      const repeated = this.byShipment(awb)
      if (repeated) return repeated.id
      if (this.owned(awb) || this.sql.exec("SELECT 1 FROM shipments WHERE awb=? AND contact='SUPPRESSED'", awb).toArray().length ||
          this.sql.exec('SELECT 1 FROM tms_quarantine WHERE awb=?', awb).toArray().length) return null
      const existingDeadline = this.deadline(awb)
      if (existingDeadline && existingDeadline <= Date.now()) return null
      const now = Date.now()
      const fresh = this.io.createCase(crypto.randomUUID(), awb)
      if (!fresh || !this.io.updateWorkflow(fresh.id, fresh.version, 'CONTACTED').applied) throw new Error('Conversation admission unavailable')
      const reason = reasonCategory(admitted.reason)
      const deadline = this.deadline(awb)
      const draft: Draft = reason === 'unreachable' ? { action: 'reattempt' } : reason === 'address_issue' ? { action: 'address' } : {}
      this.sql.exec(`INSERT INTO recovery_conversations (id,awb,locale,reason,draft,reminder_at,close_at,created_at)
        VALUES (?,?,?,?,?,?,?,?)`, fresh.id, awb, locale, reason, JSON.stringify(draft), Math.min(now + reminderDelayMs, deadline), deadline, now)
      this.store(fresh.id, '@open', locale, opening(reason))
      return fresh.id
    }))
    return id ? this.retrieve(id, true) : deny('INELIGIBLE')
  }

  async retrieve(id: string, openingOnly = false) {
    const state = this.session(id)
    if (!state) return deny('NOT_FOUND')
    if (openingOnly) {
      const first = this.stored(id, '@open')
      return this.view(id, first ? [first] : [])
    }
    const records = this.sql.exec<StoredTurn>(`
      SELECT message_id,locale,reply,proposal_id FROM recovery_turns
      WHERE conversation_id=? AND message_id IN ('@reminder','@silence') ORDER BY created_at,rowid
    `, id).toArray()
    const prompt = this.sql.exec<StoredTurn>(`
      SELECT message_id,locale,reply,proposal_id FROM recovery_turns
      WHERE conversation_id=? AND proposal_id=? AND reply IN ('confirmDate','confirmAddress','confirmPayment','confirmRto') LIMIT 1
    `, id, state.proposal_id).toArray()[0]
    if (prompt) records.push(prompt)
    const command = this.priorCommand(state)
    if (command) records.push({
      message_id: `@command:${command.id}:${command.status}`, reply: commandReply(command.status, command.kind),
      locale: state.locale, proposal_id: null,
    })
    return this.view(id, records)
  }

  customerView(id: string, locale: Locale, acknowledged: Set<string>) {
    const records = this.sql.exec<StoredTurn>(`
      SELECT message_id,locale,reply,proposal_id,created_at FROM recovery_turns
      WHERE conversation_id=? AND (message_id IN ('@open','@reminder') OR message_id LIKE 'customer:%')
      ORDER BY created_at,rowid
    `, id).toArray()
    const state = this.session(id)
    const command = state && this.priorCommand(state)
    if (command) records.push({
      message_id: `@command:${command.id}:${command.status}`, reply: commandReply(command.status, command.kind),
      locale, proposal_id: null,
      created_at: this.sql.exec<{ updated_at: number }>('SELECT updated_at FROM mutation_commands WHERE id=?', command.id).one().updated_at,
    })
    return this.view(id, records, { locale, acknowledged })
  }

  customerProposalMatches(id: string, proposal: string) {
    const state = this.session(id)
    const current = state && this.io.getCase(id)
    return !!(state && current && this.activeProposal(state, current)?.id === proposal)
  }

  customerTurnCommitted(id: string, message: string) {
    return !!this.stored(id, message)?.reply
  }

  private finishTurn(state: Session, turn: Turn, reply: Reply | null, draft: Draft,
    proposal: string | null = null, command: string | null = state.command_id, escalation = state.escalation,
    confirmedProposal: string | null = null) {
    this.sql.exec(`UPDATE recovery_conversations SET revision=revision+1, draft=?, proposal_id=?, command_id=?,
      reminder_at=NULL, locale=?, script=?, escalation=?, unclear_count=? WHERE id=?`,
    JSON.stringify(draft), proposal, command, state.locale, state.script, escalation,
    reply === 'clarify' ? state.unclear_count + 1 : 0, state.id)
    const promptProposal = reply && Object.values(proposalReplies).includes(reply) ? proposal : null
    this.store(state.id, turn.messageId, state.locale, reply, confirmedProposal ?? promptProposal)
  }

  private async replyToTurn(turn: Turn) {
    const row = this.stored(turn.id, turn.messageId)
    return this.view(turn.id, row ? [row] : [])
  }

  private changeWorkflow(id: string, target: Workflow) {
    const current = this.io.getCase(id)
    return !!current && (current.workflow === target || this.io.updateWorkflow(id, current.version, target).applied)
  }

  private currentWorkflow(state: Session, version: number) {
    const fresh = this.io.getCase(state.id)
    return fresh && fresh.contact === 'ALLOWED' &&
      !this.owned(fresh.awb) && fresh.version === version && Date.now() < this.deadline(fresh.awb) ? fresh : null
  }

  private current(state: Session, version: number) {
    return this.session(state.id)?.revision === state.revision ? this.currentWorkflow(state, version) : null
  }

  private continueAfterAddress(state: Session, turn: Turn, version: number) {
    return this.io.wake(this.deadline(state.awb), () => this.tx(() => {
      const current = this.current(state, version)
      if (current?.workflow !== 'VERIFIED_RESOLVED' || this.session(state.id)?.escalation === 'ABUSE') return false
      const command = this.priorCommand(state)
      if (command?.kind !== 'address' || command.status !== 'VERIFIED' || command.evidence !== 'ATTRIBUTED') return false
      this.sql.exec("UPDATE conversations SET workflow='COLLECTING',version=version+1 WHERE id=?", state.id)
      this.sql.exec('UPDATE recovery_conversations SET close_at=?,draft=? WHERE id=?',
        this.deadline(state.awb), JSON.stringify({ action: 'reattempt' }), state.id)
      this.store(state.id, turn.messageId, state.locale, null)
      this.sql.exec("INSERT INTO events (kind,conversation_id,version,created_at) VALUES ('workflow_updated',?,?,?)", state.id, version + 1, Date.now())
      return true
    }))
  }

  private recordVoiceConsent(turn: Turn, permission: 'allow' | 'suppress') {
    const result = this.tx(() => {
      const state = this.session(turn.id)
      const current = state && this.io.getCase(state.id)
      if (!state || !current) return deny('NOT_FOUND')
      const already = this.stored(state.id, turn.messageId)
      if (already) return already.reply ? null : deny('INTERLEAVED')
      // Revocation is monotonic. An older refusal can still withdraw permission.
      if (turn.expectedRevision > state.revision || (permission === 'allow' && turn.expectedRevision !== state.revision)) {
        return deny('STALE')
      }
      if (permission === 'allow') {
        if (turn.replyTo) return deny('INVALID')
        if (this.busy.has(state.id)) return deny('BUSY')
        if (current.contact !== 'ALLOWED' || current.voice === 'SUPPRESSED' || this.owned(state.awb) ||
            !activeWorkflows.has(current.workflow) || state.escalation === 'ABUSE' || Date.now() >= this.deadline(state.awb)) {
          return deny('INELIGIBLE')
        }
      }
      const fromText = turn.input.kind === 'text'
      const locale = turn.input.kind === 'text' ? localeFor(languageOf(turn.input.text.toLowerCase(), state.locale), state.locale) : state.locale
      const reply: Reply = permission === 'allow' ? (fromText ? 'voiceAllowedText' : 'voiceAllowedChoice')
        : (fromText ? 'voiceSuppressedText' : 'voiceSuppressedChoice')
      this.sql.exec('UPDATE shipments SET voice=? WHERE awb=?', permission === 'allow' ? 'ALLOWED' : 'SUPPRESSED', current.awb)
      this.sql.exec('UPDATE recovery_conversations SET reminder_at=NULL,revision=revision+1 WHERE id=?', state.id)
      this.store(state.id, turn.messageId, locale, reply)
      return null
    })
    return result ?? this.replyToTurn(turn)
  }

  async turn(value: Turn) {
    const parsed = turnRequest.safeParse(value)
    if (!parsed.success) return deny('INVALID')
    const turn = parsed.data
    const state = this.session(turn.id)
    const current = state && this.io.getCase(turn.id)
    const tenant = this.io.tenant()
    if (!state || !current || !tenant) return deny('NOT_FOUND')
    const previous = this.stored(state.id, turn.messageId)
    if (previous?.reply) return this.replyToTurn(turn)
    const input = turn.input
    const stop = (input.kind === 'choice' && input.value === 'no_contact') ||
      (input.kind === 'text' && (isDirectStop(input.text) || isMixedStop(input.text)))
    if (stop) {
      await this.io.journal.stop(state.id, () => {
        if (this.stored(state.id, turn.messageId)?.reply === 'suppressed') return
        this.sql.exec("UPDATE recovery_conversations SET reminder_at=NULL,close_at=NULL,draft='{}',proposal_id=NULL,revision=revision+1 WHERE awb=?", state.awb)
        this.store(state.id, turn.messageId, state.locale, 'suppressed')
      })
      return this.view(state.id, [])
    }

    const permission = input.kind === 'text' ? voiceDirective(input.text) :
      input.kind === 'choice' && input.value === 'allow_voice_call' ? 'allow' :
        input.kind === 'choice' && input.value === 'no_calls' ? 'suppress' : undefined
    if (permission) return this.recordVoiceConsent(turn, permission)

    const draft = readDraft(state)
    const proposal = this.activeProposal(state, current)
    const expected = proposal ? 'confirmation'
      : draft.action === 'address' ? 'address'
        : draft.action === 'reattempt' ? (draft.date ? 'slot' : 'date')
          : draft.action === 'paymentMode' ? 'payment' : 'none'
    const referenceTime = Date.now()
    let candidate = input.kind === 'text' ? (await interpret({
      message: input.text, referenceTime, context: {
        expected, language: state.locale, reason: state.reason === 'refused' ? 'other' : state.reason,
        ...(proposal ? { proposal: candidateActions[proposal.kind] } : {}),
      },
    })).candidate : null
    if (proposal?.kind === 'reattempt' && input.kind === 'text' && (!candidate || candidate.intent === 'clarification')) {
      const edit = localInterpretation({ message: input.text, referenceTime, context: { expected: 'date', language: state.locale } })
      if (edit?.intent === 'reschedule' && (edit.dateExpression || edit.slot)) candidate = edit
    }

    if (this.busy.has(state.id)) return deny('BUSY')
    if (previous) {
      // A crash before an atomic result leaves a marker. Fail closed, preserving
      // any journal evidence. The original input is never stored or reapplied.
      return deny('INTERLEAVED')
    }
    if (this.stored(state.id, turn.messageId)) return this.replyToTurn(turn)
    if (state.revision !== turn.expectedRevision) return deny('STALE')
    const scope = this.current(state, current.version)
    const pendingAbuse = candidate?.intent === 'abuse' && state.escalation !== 'ABUSE' && scope &&
      ['COMMITTING', 'WRITE_UNCERTAIN'].includes(scope.workflow)
    if (pendingAbuse) {
      // Keep the admitted command and its independent reconciliation intact.
      this.tx(() => this.finishTurn(state, turn, 'abuse', {}, null, state.command_id, 'ABUSE'))
      return this.replyToTurn(turn)
    }
    const action = this.action(turn, candidate)
    const followOn = scope?.workflow === 'VERIFIED_RESOLVED' && state.escalation !== 'ABUSE' &&
      action === 'reattempt' && !turn.replyTo &&
      (input.kind === 'choice' && input.value === 'reschedule' ||
       input.kind === 'text' && candidate?.intent === 'reschedule' && !candidate.ambiguous)
    if (!scope || (!activeWorkflows.has(scope.workflow) && !followOn)) {
      return this.retrieve(state.id)
    }
    this.busy.add(state.id)
    if (candidate) {
      state.locale = localeFor(candidate, state.locale)
      if (candidate.script !== 'unknown') state.script = candidate.script
    }
    try {
      if (followOn && (!await this.continueAfterAddress(state, turn, scope.version) || !this.currentWorkflow(state, scope.version + 1))) return this.retrieve(state.id)
      if (!followOn) this.tx(() => {
        this.store(state.id, turn.messageId, state.locale, null)
        this.sql.exec('UPDATE recovery_conversations SET reminder_at=NULL WHERE id=?', state.id)
      })
      const complete = (reply: Reply | null, next: Draft = {}, escalation = state.escalation) => {
        this.tx(() => this.finishTurn(state, turn, reply, next, null, state.command_id, escalation))
        return this.replyToTurn(turn)
      }
      if (candidate?.intent === 'abuse' || candidate?.intent === 'not_ordered' || candidate?.intent === 'unsupported' ||
          (input.kind === 'choice' && input.value === 'help')) {
        const abuse = candidate?.intent === 'abuse'
        const dispute = candidate?.intent === 'not_ordered'
        this.tx(() => {
          this.changeWorkflow(state.id, abuse ? 'CLOSED_ABUSE' : 'NEEDS_HUMAN')
          this.finishTurn(state, turn, abuse ? 'abuse' : dispute ? 'dispute' : 'human', {}, null, state.command_id,
            abuse ? 'ABUSE' : dispute ? 'ORDER_DISPUTE' : candidate ? 'UNSUPPORTED' : 'CUSTOMER_REQUEST')
        })
        return this.replyToTurn(turn)
      }
      const confirm = (input.kind === 'choice' && input.value === 'confirm') ||
        (candidate?.confirmation === 'positive' && !candidate.ambiguous)
      if ((turn.replyTo && turn.replyTo !== proposal?.id) ||
          (proposal && (confirm || (input.kind === 'choice' && input.value === 'reject') || candidate?.confirmation === 'negative') &&
           turn.replyTo !== proposal.id)) {
        this.tx(() => this.finishTurn(state, turn, 'stale', draft, proposal?.id ?? null))
        return this.replyToTurn(turn)
      }
      if (confirm) {
        if (!proposal) return complete('stale', draft)
        const binding: Binding = {
          tenant, conversationId: state.id, awb: state.awb, proposalId: proposal.id, revision: proposal.revision,
          ...(proposal.kind === 'rto' ? { parcelRefused: true } : {}),
        }
        const result = await this.io.journal.confirm(binding, (id) =>
          this.finishTurn(state, turn, 'processing', {}, null, id, state.escalation, proposal.id))
        if (result.ok) {
          // Existing journal idempotency can recover the linked outcome.
          if (!this.stored(state.id, turn.messageId)?.reply && this.session(state.id)?.revision === state.revision) {
            this.tx(() => this.finishTurn(state, turn, 'processing', {}, null, result.commandId, state.escalation, proposal.id))
          }
          return this.replyToTurn(turn)
        }
        if (!this.currentWorkflow(state, current.version)) return this.view(state.id, [])
        this.changeWorkflow(state.id, 'COLLECTING')
        return complete('stale')
      }

      const reject = (input.kind === 'choice' && input.value === 'reject') ||
        (candidate?.intent === 'rejection' && (!proposal || candidate.confirmation === 'negative'))
      if (reject) {
        this.changeWorkflow(state.id, 'COLLECTING')
        return complete('rejected', draft.action ? { action: draft.action } : {})
      }

      const change = input.kind !== 'text' || (candidate && !candidate.ambiguous && (
        candidate.intent === 'correction' || candidate.intent === 'reschedule' || candidate.intent === 'address_correction' ||
        candidate.intent === 'payment_interest' || candidate.intent === 'parcel_refusal'
      )) || (proposal?.kind === 'reattempt' && (candidate?.slot || candidate?.dateExpression)) ||
        (input.kind === 'text' && /^(?:line1|landmark|city|pin)\s*:/iu.test(input.text.trim()))
      const addressFollowOn = this.priorCommand(state)?.kind === 'address' && scope.workflow !== 'CONTACTED'
      if (!action || (addressFollowOn && action !== 'reattempt') || (proposal && !change)) {
        if (state.unclear_count >= 1) {
          this.changeWorkflow(state.id, 'NEEDS_HUMAN')
          return complete('human', {}, 'UNRESOLVED_INTENT')
        }
        this.tx(() => this.finishTurn(state, turn, 'clarify', draft, proposal?.id ?? null))
        return this.replyToTurn(turn)
      }
      if (!this.changeWorkflow(state.id, 'COLLECTING')) return this.view(state.id, [])
      const nextScope = this.io.getCase(state.id)!
      const next: Draft = action === draft.action ? { ...draft } : { action }
      let mutation: MutationInput
      if (action === 'reattempt') {
        const expr = input.kind === 'date' ? input.value : candidate?.dateExpression
        const requestedSlot = input.kind === 'slot' ? input.value : candidate?.slot
        if (expr) {
          const date = deliveryDate(expr, Date.now())
          if (date.status !== 'valid') return complete('badDate', { ...next, date: undefined })
          next.date = date.date
        }
        if (requestedSlot === 'ambiguous') return complete('slot', { ...next, slot: undefined })
        if (requestedSlot) next.slot = requestedSlot
        if (!next.date) return complete('date', next)
        if (deliveryDate(next.date, Date.now()).status !== 'valid') return complete('badDate', { ...next, date: undefined })
        if (!next.slot) return complete('slot', next)
        mutation = { kind: 'reattempt', awb: state.awb, body: { date: next.date, slot: next.slot, note: 'Customer-confirmed delivery request' } }
      } else if (action === 'address') {
        const details = input.kind === 'address' ? input.value : input.kind === 'text' ? parseAddressText(input.text) : null
        if (!details) return complete('address', next)
        mutation = { kind: 'address', awb: state.awb, body: details }
      } else if (action === 'paymentMode') {
        mutation = { kind: 'paymentMode', awb: state.awb, body: { mode: 'prepaid' } }
      } else {
        mutation = { kind: 'rto', awb: state.awb, body: { reason: 'Customer explicitly refused the parcel' } }
      }
      const issued = await this.io.journal.propose(state.id, nextScope.version, mutation, (binding) =>
        this.finishTurn(state, turn, proposalReplies[action], next, binding.proposalId, state.command_id, null))
      if (issued.ok) return this.replyToTurn(turn)
      // This turn still owns the ordinary workflow. A voice-only revocation can
      // advance the turn revision while leaving this result safe to record.
      if (!this.currentWorkflow(state, nextScope.version)) return this.view(state.id, [])
      if (issued.code === 'ALREADY_PREPAID') return complete('alreadyPrepaid')
      if (issued.code === 'SERVICEABILITY_REQUIRED') {
        if ('pinFailure' in issued && issued.pinFailure === 'unavailable') {
          this.changeWorkflow(state.id, 'NEEDS_HUMAN')
          return complete('human', {}, 'PIN_UNAVAILABLE')
        }
        return complete('pin', next, 'PIN_UNSERVICEABLE')
      }
      this.changeWorkflow(state.id, 'NEEDS_HUMAN')
      return complete('unavailable', {}, 'PROVIDER_ELIGIBILITY')
    } finally {
      this.busy.delete(state.id)
    }
  }

  private action(turn: Turn, candidate: Candidate | null): Action | undefined {
    const input = turn.input
    if (input.kind === 'date' || input.kind === 'slot') return 'reattempt'
    if (input.kind === 'address') return 'address'
    if (input.kind === 'choice') {
      if (input.value === 'reschedule') return 'reattempt'
      if (input.value === 'address') return 'address'
      if (input.value === 'prepaid') return 'paymentMode'
      if (input.value === 'refuse') return 'rto'
      return
    }
    if (candidate?.intent === 'parcel_refusal' && !candidate.ambiguous) return 'rto'
    if (candidate?.intent === 'payment_interest' && !candidate.ambiguous) return 'paymentMode'
    if (candidate?.intent === 'address_correction' && !candidate.ambiguous || /^(?:line1|landmark|city|pin)\s*:/iu.test(input.text.trim())) return 'address'
    if (candidate && ['reschedule', 'correction', 'clarification'].includes(candidate.intent) &&
        (candidate.intent === 'reschedule' || candidate.dateExpression || candidate.slot)) return 'reattempt'
  }

  takeOver(id: string, workflowRevision: number) {
    if (!this.session(id)) return deny('NOT_FOUND')
    return this.io.journal.takeover(id, workflowRevision)
  }

  nextWake() {
    return this.sql.exec<{ due: number | null }>(`SELECT MIN(at) AS due FROM (
      SELECT MIN(reminder_at) AS at FROM recovery_conversations UNION ALL SELECT MIN(close_at) FROM recovery_conversations
    )`).one().due
  }

  tick(now: number) {
    const due = this.sql.exec<Session>(`SELECT * FROM recovery_conversations
      WHERE reminder_at<=? OR close_at<=? LIMIT 3`, now, now).toArray()
    for (const session of due) this.tx(() => {
      const current = this.io.getCase(session.id)
      if (!current || current.contact !== 'ALLOWED' || this.owned(session.awb) || !activeWorkflows.has(current.workflow)) {
        this.sql.exec('UPDATE recovery_conversations SET reminder_at=NULL,close_at=NULL WHERE id=?', session.id)
        return
      }
      const engaged = this.sql.exec("SELECT 1 FROM recovery_turns WHERE conversation_id=? AND message_id NOT LIKE '@%' LIMIT 1", session.id).toArray().length > 0
      if (now >= this.deadline(session.awb)) {
        this.changeWorkflow(session.id, engaged ? 'NEEDS_HUMAN' : 'CLOSED_NO_REPLY')
        this.sql.exec(`UPDATE recovery_conversations SET reminder_at=NULL,close_at=NULL,proposal_id=NULL,
          draft='{}',escalation=?,revision=revision+1 WHERE id=?`, engaged ? 'RECOVERY_DEADLINE' : 'NO_REPLY', session.id)
        if (!engaged) this.store(session.id, '@silence', session.locale, 'noReply')
        return
      }
      if (session.reminder_at !== null && session.reminder_at <= now) {
        this.sql.exec('UPDATE recovery_conversations SET reminder_at=NULL WHERE id=?', session.id)
        if (!engaged && current.workflow === 'CONTACTED' && !this.stored(session.id, '@reminder')) {
          this.store(session.id, '@reminder', session.locale, 'reminder')
        }
      }
    })
  }
}
