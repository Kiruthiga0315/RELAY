import { normalizeMessage } from '../ai/calendar'
import { isDirectStop, isMixedStop, parseAddressText, voiceDirective, type Locale } from '../conversation/contracts'
import type { ConversationOrchestrator } from '../conversation/orchestrator'
import { decryptCredential, encryptCredential, tenantIdentity, type CredentialEnvelope } from '../tenant/credentials'
import { allowedDate } from '../tms/contracts'
import type { CustomerAuthorization } from './authorization'
import type { CustomerTurn } from './contract'
import { keyFor, type Session } from './state'

type Read = Awaited<ReturnType<ConversationOrchestrator['customerView']>>
type Input = CustomerTurn['input']
type Label = Exclude<Input, { kind: 'text' | 'address' }> | { kind: 'address' | 'text' }
type Stored = {
  fingerprint: string
  at: number
  kind: Label
  envelope?: CredentialEnvelope
  state: 'reserved' | 'accepted' | 'rejected'
  error?: string
}

const deny = (code: string) => ({ ok: false as const, code })
const rowKey = (id: string, message: string) => `customer-turn:v1:${id}:${message}`
const day = 86_400_000
const form = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })

function dates(now: number) {
  const fields = Object.fromEntries(form.formatToParts(now).map(({ type, value }) => [type, value]))
  const first = Date.parse(`${fields.year}-${fields.month}-${fields.day}T00:00:00Z`)
  return Array.from({ length: 4 }, (_, i) => new Date(first + i * day).toISOString().slice(0, 10)).filter((date) => allowedDate(date, now))
}

const closed = new Set(['closed_no_reply', 'closed_refusal', 'closed_abuse', 'needs_human'])
type Ports = {
  storage: DurableObjectStorage
  tenant: () => string | undefined
  scope: (id: string) => { awb: string; contact: string; voice: string } | undefined
  proposalMatches: (id: string, proposal: string) => boolean
  project: (id: string, locale: Locale, acknowledged: Set<string>) => Promise<Read>
  turn: ConversationOrchestrator['turn']
  committed: (id: string, message: string) => boolean
  identityKey?: string
  encryptionKey?: string
}

export class CustomerChannel {
  private running = new Set<string>()
  constructor(private ports: Ports) {}

  private get kv() { return this.ports.storage.kv }
  private current(auth: CustomerAuthorization) {
    const state = this.kv.get<Session>(keyFor(auth.id))
    return state && auth.tenant === this.ports.tenant() && state.id === auth.session &&
      auth.expiresAt === state.expiresAt && Date.now() < state.expiresAt &&
      this.ports.scope(auth.id)?.awb === state.shipment ? state : null
  }

  private update(auth: CustomerAuthorization, write: (state: Session) => void) {
    return this.ports.storage.transactionSync(() => {
      const current = this.current(auth)
      if (!current) return false
      write(current)
      this.kv.put(keyFor(auth.id), current)
      return true
    })
  }

  async read(auth: CustomerAuthorization) {
    const session = this.current(auth)
    if (!session) return deny('UNAUTHORIZED')
    const tenant = auth.tenant
    const inputs = await Promise.all(session.inputIds.map(async (messageId) => {
      const record = this.kv.get<Stored>(rowKey(auth.id, messageId))
      if (!record) return null
      const admitted = record.state === 'accepted' ||
        (record.state === 'reserved' && this.ports.committed(auth.id, 'customer:' + messageId))
      const delivery = admitted ? 'accepted' as const : record.state === 'rejected' ? 'rejected' as const : 'uncertain' as const
      return {
        id: messageId, at: record.at, direction: 'customer' as const, delivery, input: record.kind,
        text: record.envelope ? await decryptCredential(this.ports.encryptionKey, tenant, record.envelope,
          `relay:customer-text:v1:${auth.id}:${messageId}`) : undefined,
      }
    }))
    const fresh = this.current(auth)
    if (!fresh) return deny('UNAUTHORIZED')
    const acknowledged = new Set(Object.keys(fresh.offered).filter((id) => fresh.offered[id].acknowledged))
    const view = await this.ports.project(auth.id, fresh.locale, acknowledged)
    if (!view.ok) return deny('UNAUTHORIZED')
    const final = this.current(auth)
    if (!final) return deny('UNAUTHORIZED')
    const at = Date.now()
    const { conversation, customerDraft } = view
    const messages = view.messages.filter((item) => !item.proposalId || (item.proposalId === conversation.proposal?.id &&
      conversation.proposal.expires_at > at)).map((item) => {
      const offer = final.offered[item.id] ??= { id: crypto.randomUUID() }
      return { id: offer.id, direction: 'agent' as const, text: item.text, at: item.at ?? at, acknowledged: !!offer.acknowledged,
        proposalId: item.proposalId }
    })
    this.kv.put(keyFor(auth.id), final)
    const command = conversation.command && { action: conversation.command.kind, status: conversation.command.status }
    const proposal = conversation.proposal && conversation.proposal.expires_at > at && messages.some((message) => message.proposalId === conversation.proposal?.id)
      ? { id: conversation.proposal.id, kind: conversation.proposal.kind, expiresAt: conversation.proposal.expires_at } : null
    return { ok: true as const, version: 1 as const, scope: final.viewId, shipment: final.shipment.slice(-4), locale: fresh.locale,
      revision: conversation.revision, deadline: conversation.deadline, now: at, reason: conversation.reason,
      pinStatus: conversation.escalation?.reason === 'PIN_UNAVAILABLE' ? 'unknown' as const :
        conversation.escalation?.reason === 'PIN_UNSERVICEABLE' ? 'unserviceable' as const : null,
      paymentMode: proposal?.kind === 'paymentMode' ? 'cod' as const :
        command?.action === 'paymentMode' && command.status === 'VERIFIED' ? 'prepaid' as const : null,
      status: conversation.workflow.toLowerCase(), contact: conversation.contact, voice: conversation.voice,
      owned: conversation.ownership === 'human', readOnly: at >= conversation.deadline || closed.has(conversation.workflow.toLowerCase()),
      command, proposal, draft: customerDraft ?? {}, dates: dates(at),
      messages: [...inputs.filter((item) => item !== null), ...messages].sort((a, b) => a.at - b.at),
    }
  }

  async submit(auth: CustomerAuthorization, scope: string | undefined, request: CustomerTurn): Promise<Awaited<ReturnType<CustomerChannel['read']>>> {
    const current = this.current(auth)
    if (!current) return deny('UNAUTHORIZED')
    if (scope !== current.viewId) return deny('UNAUTHORIZED')
    const { messageId, input, expectedRevision, replyTo } = request
    // Canonical parsed input is bound to this conversation, proposal and revision.
    const fingerprint = await tenantIdentity(this.ports.identityKey, JSON.stringify(['customer-turn:v1', auth.id, expectedRevision, replyTo ?? null, input]))
    if (!this.current(auth)) return deny('UNAUTHORIZED')
    const storedKey = rowKey(auth.id, messageId)
    const old = this.kv.get<Stored>(storedKey)
    if (old) {
      if (old.fingerprint !== fingerprint) return deny('CONFLICT')
      if (old.state === 'rejected') return deny(old.error ?? 'UNAVAILABLE')
      if (old.state === 'accepted' || this.ports.committed(auth.id, 'customer:' + messageId)) return this.read(auth)
      return deny(this.running.has(storedKey) ? 'BUSY' : 'INTERLEAVED')
    }
    const text = input.kind === 'text' ? input.text : null
    const stop = input.kind === 'choice' && input.value === 'no_contact' || text !== null && (isDirectStop(text) || isMixedStop(text))
    const revoke = !stop && (input.kind === 'choice' && input.value === 'no_calls' || text !== null && voiceDirective(text) === 'suppress')
    const safety = stop || revoke
    const guard = safety ? `${auth.id}:${stop ? 'stop' : 'no-calls'}` : auth.id
    const blocked = () => {
      const scope = this.ports.scope(auth.id)
      if (this.running.has(guard)) return 'BUSY'
      if (stop && scope?.contact === 'SUPPRESSED' || revoke && scope?.voice === 'SUPPRESSED') return 'STALE'
      if (!safety && replyTo && !this.ports.proposalMatches(auth.id, replyTo)) return 'STALE'
    }
    const before = blocked()
    if (before) return deny(before)
    if (!safety && this.current(auth)!.inputIds.length >= 80) return deny('BUSY')
    const keep = text !== null && !parseAddressText(text) && !/^(line1|landmark|city|pin)\s*:/iu.test(normalizeMessage(text))
    const envelope = keep ? await encryptCredential(this.ports.encryptionKey, auth.tenant, text,
      `relay:customer-text:v1:${auth.id}:${messageId}`) : undefined
    if (!this.current(auth)) return deny('UNAUTHORIZED')
    if (this.kv.get(storedKey)) return this.submit(auth, scope, request)
    const after = blocked()
    if (after) return deny(after)
    const reserved = this.update(auth, (state) => {
      state.inputIds.push(messageId)
      const kind: Label = input.kind === 'text' || input.kind === 'address' ? { kind: input.kind } : input
      this.kv.put<Stored>(storedKey, { fingerprint, at: Date.now(), kind, envelope, state: 'reserved' })
    })
    if (!reserved) return deny('UNAUTHORIZED')
    this.running.add(storedKey)
    this.running.add(guard)
    try {
      const result = await this.ports.turn({ ...request, id: auth.id, messageId: 'customer:' + messageId })
      const record = this.kv.get<Stored>(storedKey)!
      const committed = this.ports.committed(auth.id, 'customer:' + messageId)
      const state = committed ? 'accepted' : result.ok ? 'rejected' : result.code === 'INTERLEAVED' ? 'reserved' : 'rejected'
      const error = result.ok ? 'STALE' : result.code
      this.kv.put<Stored>(storedKey, { ...record, state, ...(state === 'rejected' ? { error, envelope: undefined } : {}) })
      return committed ? this.read(auth) : deny(error)
    } finally {
      this.running.delete(storedKey)
      this.running.delete(guard)
    }
  }

  accept(auth: CustomerAuthorization, scope: string | undefined, ids: string[]) {
    if (this.current(auth)?.viewId !== scope || !scope) return deny('UNAUTHORIZED')
    const accepted = this.update(auth, (session) => {
      for (const item of Object.values(session.offered)) if (ids.includes(item.id)) item.acknowledged = true
    })
    return accepted ? { ok: true as const } : deny('UNAUTHORIZED')
  }

  language(auth: CustomerAuthorization, scope: string | undefined, locale: Locale) {
    if (this.current(auth)?.viewId !== scope || !scope) return deny('UNAUTHORIZED')
    return this.update(auth, (session) => { session.locale = locale }) ? this.read(auth) : deny('UNAUTHORIZED')
  }
}
