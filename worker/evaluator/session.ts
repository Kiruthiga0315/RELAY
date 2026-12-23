import { localInterpretation } from '../ai/local'
import { isDirectStop, isMixedStop, voiceDirective, type Action, type Turn } from '../conversation/contracts'
import type { ConversationOrchestrator } from '../conversation/orchestrator'

type Recovery = Awaited<ReturnType<ConversationOrchestrator['retrieve']>>
type View = Extract<Recovery, { ok: true }>
type ErrorCode = Extract<Recovery, { ok: false }>['code']
type Message = View['messages'][number]
type Prompt = { proposal: string; message: string; challenge?: string }
type Session = { handle: string; expiresAt: number; prompt?: Prompt; challengeRequired?: boolean; interrupted?: string }
type Ports = {
  storage: DurableObjectStorage
  start: (awb: string) => Promise<Recovery>
  get: (id: string) => Promise<Recovery>
  turn: (turn: Turn) => Promise<Recovery>
  mint: (id: string) => Promise<string>
  now: () => number
  sleep: (ms: number) => Promise<void>
}

const replyBudgetMs = 1_800
const pollMs = 100
const statusAccessMs = 7 * 60_000
const pending = new Set(['READY', 'DISPATCHING', 'RESPONSE_UNVERIFIED', 'WRITE_UNCERTAIN'])
const proposalIntent = {
  reattempt: 'reschedule', address: 'address_correction', paymentMode: 'payment_interest', rto: 'parcel_refusal',
} as const satisfies Record<Action, string>
const deny = (code: ErrorCode) => ({ ok: false as const, code })
const success = (messages: { text: string }[] = []) => ({ ok: true as const, messages })
const key = (id: string) => `evaluator:v1:${id}`
const contactAllowed = (view: View) => view.conversation.contact === 'ALLOWED' && view.conversation.ownership === 'automation'
const canSpeak = (view: View) => contactAllowed(view) && view.conversation.escalation?.reason !== 'ABUSE'
const visible = (messages: Message[]) => [...new Map(messages.map(({ id, text }) => [id, { text }])).values()]

function confirmation(text: string, referenceTime: number, action?: Action) {
  return localInterpretation({
    message: text, referenceTime, context: { expected: 'confirmation', proposal: action ? proposalIntent[action] : 'reschedule' },
  })?.confirmation
}

function snapshotPrompt(view: View) {
  return view.conversation.proposal && view.messages.find(({ id }) => !id.startsWith(`${view.conversation.id}:@`))
}

function commandMessage(view: View) {
  return view.messages.filter(({ id }) => id.startsWith(`${view.conversation.id}:@command:`))
}

function appendChallenge(message: Message, challenge?: string) {
  return challenge ? { ...message, text: `${message.text} To confirm these exact details, reply CONFIRM ${challenge}.` } : message
}

export class EvaluatorSession {
  private busy = new Map<string, Session>()
  constructor(private io: Ports) {}

  private load(id: string) { return this.io.storage.kv.get<Session>(key(id)) }
  private save(id: string, state: Session) { this.io.storage.kv.put(key(id), state) }

  async start(awb: string) {
    const opening = await this.io.start(awb)
    if (!opening.ok) return opening
    const { id, deadline } = opening.conversation
    const expiresAt = deadline + statusAccessMs
    if (this.io.now() >= expiresAt) return deny('INELIGIBLE')
    const existing = this.load(id)
    const handle = existing?.handle ?? await this.io.mint(id)
    const latest = await this.io.get(id)
    if (!latest.ok) return latest
    // Another initializer may have minted the same session across an await.
    const saved = this.load(id) ?? { handle, expiresAt }
    this.save(id, saved)
    const closed = !canSpeak(latest) || !['NEW', 'CONTACTED', 'COLLECTING', 'AWAITING_CONFIRMATION'].includes(latest.conversation.workflow)
    const messages = !closed && this.io.now() < deadline ? visible(opening.messages) : []
    return { ...success(messages), handle: saved.handle }
  }

  private expose(state: Session, view: View, prompt: Message, forceChallenge = false) {
    const proposal = view.conversation.proposal!.id
    if (!state.prompt || state.prompt.proposal !== proposal || ((forceChallenge || state.challengeRequired) && !state.prompt.challenge)) {
      // Even across restart, only a reply containing a replacement's code can confirm it.
      const challenge = state.prompt || state.challengeRequired || forceChallenge
        ? Array.from(crypto.getRandomValues(new Uint8Array(8)), (value) => value.toString(16).padStart(2, '0')).join('')
        : undefined
      state.prompt = { proposal, message: prompt.id, ...(challenge ? { challenge } : {}) }
    }
    return appendChallenge(prompt, state.prompt.challenge)
  }

  private async outcome(view: View, command: string, until: number) {
    let latest = view
    while (canSpeak(latest) && latest.conversation.command?.id === command && pending.has(latest.conversation.command.status)) {
      const remaining = until - this.io.now()
      if (remaining <= 0) break
      await this.io.sleep(Math.min(remaining, pollMs))
      const current = await this.io.get(view.conversation.id)
      if (!current.ok || current.conversation.command?.id !== command) return []
      latest = current
    }
    return canSpeak(latest) ? commandMessage(latest) : []
  }

  async message(id: string, handle: string, text: string) {
    const state = this.load(id)
    if (!state || state.handle !== handle || this.io.now() >= state.expiresAt) return deny('NOT_FOUND')
    // Use the orchestrator's own safety recognition to keep STOP and voice
    // revocation independent of an ordinary turn's provider-read or status wait.
    if (isDirectStop(text) || isMixedStop(text) || voiceDirective(text) === 'suppress') {
      const current = await this.io.get(id)
      if (!current.ok) return current
      const result = await this.io.turn({
        id, messageId: `eval:${crypto.randomUUID()}`, expectedRevision: current.conversation.revision, input: { kind: 'text', text },
      })
      if (!result.ok) return result
      const latest = await this.io.get(id)
      return success(latest.ok && canSpeak(latest) ? visible(result.messages) : [])
    }

    const active = this.busy.get(id)
    if (active) {
      if (confirmation(text, this.io.now()) === 'positive') {
        active.challengeRequired = true
        this.save(id, active)
      }
      return deny('BUSY')
    }
    this.busy.set(id, state)
    try {
      return await this.ordinary(id, text, state)
    } finally {
      this.busy.delete(id)
    }
  }

  private async ordinary(id: string, text: string, state: Session) {
    const before = await this.io.get(id)
    if (!before.ok) return before
    if (!canSpeak(before)) return success()
    const prompt = snapshotPrompt(before)
    const proposal = before.conversation.proposal
    if (state.interrupted) {
      // Recover from current durable state rather than applying a new request
      // as though it could be distinguished from the interrupted request.
      delete state.interrupted
      state.challengeRequired = true
      const result = prompt ? [this.expose(state, before, prompt, true)] : commandMessage(before)
      this.save(id, state)
      return result.length ? success(visible(result)) : deny('INTERLEAVED')
    }

    const scoped = !!(prompt && state.prompt?.proposal === proposal?.id && state.prompt?.message === prompt.id)
    const phrase = /^confirm ([0-9a-f]{16})$/iu.exec(text.trim())
    const candidate = confirmation(text, this.io.now(), proposal?.kind)
    const affirmative = candidate === 'positive'
    const matchingChallenge = !!(phrase && scoped && state.prompt?.challenge === phrase[1].toLowerCase())
    const exactConsent = matchingChallenge || (affirmative && scoped && !state.prompt?.challenge && !state.challengeRequired)
    if ((affirmative || phrase) && !exactConsent) {
      state.challengeRequired = true
      const result = prompt ? [this.expose(state, before, prompt, true)] : commandMessage(before)
      this.save(id, state)
      return result.length ? success(visible(result)) : deny('STALE')
    }

    const messageId = `eval:${crypto.randomUUID()}`
    state.interrupted = messageId
    this.save(id, state)
    const processed = await this.io.turn({
      id, messageId, expectedRevision: before.conversation.revision,
      replyTo: scoped && (exactConsent || candidate === 'negative') ? proposal?.id : undefined,
      input: matchingChallenge ? { kind: 'choice', value: 'confirm' } : { kind: 'text', text },
    })
    if (!processed.ok) {
      if (processed.code !== 'INTERLEAVED') {
        delete state.interrupted
        this.save(id, state)
      }
      return processed
    }
    const end = this.io.now() + replyBudgetMs
    const latest = await this.io.get(id)
    if (!latest.ok) return latest
    let result: Message[] = []
    const unchanged = processed.conversation.revision === latest.conversation.revision &&
      processed.conversation.workflowRevision === latest.conversation.workflowRevision
    if (unchanged && contactAllowed(latest) && processed.conversation.escalation?.reason === 'ABUSE') {
      result = processed.messages
    } else if (canSpeak(latest)) {
      const command = processed.conversation.command
      const displayed = snapshotPrompt(latest)
      if (command && latest.conversation.command?.id === command.id &&
          (command.id !== before.conversation.command?.id || pending.has(command.status))) {
        result = await this.outcome(latest, command.id, end)
      } else if (unchanged &&
                 (!processed.conversation.proposal || (displayed &&
                   processed.conversation.proposal.id === latest.conversation.proposal?.id &&
                   this.io.now() < latest.conversation.proposal.expires_at))) {
        result = processed.messages.filter(({ id: message }) => !message.endsWith(':@silence') && !message.endsWith(':@reminder'))
        if (displayed) {
          result = result.map((item) => item.id === displayed.id ? this.expose(state, latest, item) : item)
        }
      }
    }
    delete state.interrupted
    this.save(id, state)
    return success(visible(result))
  }
}
