import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import type { Conversation, Input, Locale, Turn } from '../../src/customer/api.ts'

const channel = '/api/customer/v1/'
const syntheticAddress = { line1: 'Synthetic Suite 17', landmark: 'Demo Arch', city: 'Example City', pincode: '456123' }
type State = {
  reads: number; ndrReads: number; pinReads: number; deadline: number
  posts: { path: string; digest: string }[]; command: { id: string; status: string; evidence: string | null } | null
  contact: string; voice: string
}
type Evidence = Record<string, unknown>
const choice = (value: Extract<Input, { kind: 'choice' }>['value']): Input => ({ kind: 'choice', value })
const digest = (body: object) => createHash('sha256').update(JSON.stringify(body)).digest('hex')

export async function setupCustomer(base: string, token: string, name: string, tenant = 600, locale: Locale = 'en', expired = false) {
  const response = await fetch(base + '/__runtime/customer-bootstrap', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ tenant, awb: 'cmd-conv-customer-' + name, locale, expired }), signal: AbortSignal.timeout(8000),
  })
  assert.equal(response.status, 204, 'synthetic customer bootstrap')
  const header = response.headers.get('Set-Cookie')!
  assert.match(header, /^__Host-relay-customer=c1\.[0-9a-f]{24}\.[0-9a-f]+; Path=\/; Secure; HttpOnly; SameSite=Strict$/u)
  return header.split(';')[0]
}

export async function customerHttp<T = Conversation>(base: string, cookie: string, action = 'conversation', body?: object, headers?: Record<string, string>) {
  const requestHeaders = new Headers({ Cookie: cookie })
  if (body) {
    requestHeaders.set('Origin', base)
    requestHeaders.set('Content-Type', 'application/json')
    const current = await customerHttp(base, cookie)
    if (current.status === 200) requestHeaders.set('X-Relay-Conversation', current.data.scope)
  }
  new Headers(headers).forEach((value, key) => requestHeaders.set(key, value))
  const response = await fetch(base + channel + action, {
    method: body ? 'POST' : 'GET', headers: requestHeaders,
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(12000),
  })
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const buffer = await response.text()
  assert.ok(!buffer.includes('synthetic-relay-runtime-') && !(cookie.length > 100 && buffer.includes(cookie)), 'no synthetic credentials in projection')
  return { status: response.status, data: JSON.parse(buffer) as T & { error?: string } }
}

export async function customerControl(base: string, token: string, cookie: string, action = 'state') {
  const response = await fetch(base + '/__runtime/customer-state', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }), signal: AbortSignal.timeout(10000),
  })
  assert.equal(response.status, 200, 'synthetic customer observation')
  return response.json() as Promise<State>
}

function good<T>(response: Awaited<ReturnType<typeof customerHttp<T>>>, hint: string): T {
  assert.equal(response.status, 200, hint + ' ' + (response.data.error ?? ''))
  return response.data
}

async function journey(base: string, token: string, name: string, tenant: number, locale: Locale = 'en') {
  const cookie = await setupCustomer(base, token, name, tenant, locale)
  let current = good(await customerHttp(base, cookie), name + ' opening')
  const deadline = current.deadline
  async function read() {
    current = good(await customerHttp(base, cookie), name + ' read')
    return current
  }
  function request(input: Input, replyTo?: string): Turn {
    return { messageId: randomUUID(), expectedRevision: current.revision, replyTo, input }
  }
  const submit = (turn: Turn) => customerHttp(base, cookie, 'turn', turn)
  async function turn(input: Input, replyTo?: string) {
    current = good(await submit(request(input, replyTo)), name + ' ' + input.kind)
    return current
  }
  async function propose(slot: 'morning' | 'afternoon' | 'evening' = 'afternoon') {
    const date = current.dates[0]
    await turn({ kind: 'date', value: date })
    await turn({ kind: 'slot', value: slot })
    assert.equal(current.proposal?.kind, 'reattempt', name + ' reattempt review')
    assert.ok(current.messages.some((item) => item.direction === 'agent' && item.proposalId === current.proposal?.id))
    return date
  }
  const confirm = () => turn(choice('confirm'), current.proposal!.id)
  async function waitFor(...statuses: string[]) {
    for (let i = 0; i < 115; i++) {
      const state = await read()
      if (state.command && statuses.includes(state.command.status)) return state
      await delay(70)
    }
    assert.fail(name + ' expected ' + statuses.join('/') + ', got ' + current.command?.status)
  }
  const state = (action?: string) => customerControl(base, token, cookie, action)
  async function provider(operation: string, payload: object) {
    const result = await state()
    assert.equal(result.posts.length, 1, name + ' single write')
    assert.ok(result.posts[0].path.endsWith('/' + operation), name + ' exact provider operation')
    assert.equal(result.posts[0].digest, digest(payload), name + ' exact provider payload')
    assert.ok(result.reads >= 4, name + ' fresh eligibility, preflight and independent read-back')
    return { posts: 1, reads: result.reads, pinReads: result.pinReads, exactPayload: true, evidence: result.command?.evidence }
  }
  return { cookie, deadline, get current() { return current }, read, request, submit, turn, propose, confirm, waitFor, state, provider }
}

export async function verifyCustomer(base: string, token: string) {
  const evidence: Evidence = {}
  const j = await journey(base, token, 'reschedule', 601)
  const other = await journey(base, token, 'reschedule', 602)
  const sibling = await journey(base, token, 'other-shipment', 601)
  assert.notEqual(j.current.messages[0].id, other.current.messages[0].id, 'same synthetic shipment in different tenant is isolated')
  assert.notEqual(j.current.messages[0].id, sibling.current.messages[0].id, 'same tenant different shipment is isolated')
  assert.equal((await customerHttp(base, '')).status, 401)
  const expired = await setupCustomer(base, token, 'expired-access', 603, 'en', true)
  assert.equal((await customerHttp(base, expired)).status, 401)
  const tampered = j.cookie.slice(0, -1) + (j.cookie.endsWith('0') ? '1' : '0')
  assert.equal((await customerHttp(base, tampered)).status, 401)
  assert.equal((await customerHttp(base, j.cookie + '; ' + other.cookie)).status, 401)
  assert.equal((await customerHttp(base, j.cookie, 'ack', { ids: [] }, { Origin: 'https://synthetic.invalid' })).status, 403)
  assert.equal((await customerHttp(base, j.cookie, 'ack', { ids: [] }, { 'Content-Type': 'text/plain' })).status, 400)
  assert.equal((await customerHttp(base, j.cookie, 'turn', { ...j.request(choice('confirm')), tenant: 'synthetic-other' })).status, 400)
  assert.equal((await fetch(base + '/__runtime/customer-bootstrap', { method: 'POST' })).status, 404)
  assert.equal((await fetch(base + '/api/operator/resolve', { method: 'POST', headers: { Cookie: j.cookie } })).status, 404)
  const asEvaluator = await fetch(base + '/api/eval/conversations/synthetic-untrusted/messages', {
    method: 'POST', headers: { Cookie: j.cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'yes' }),
  })
  assert.equal(asEvaluator.status, 404)
  const evaluator = await fetch(base + '/api/eval/conversations', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ awb: 'cmd-conv-eval-customer-separation', tms_api_key: 'synthetic-relay-runtime-conversation-key-618' }),
  })
  assert.equal(evaluator.status, 200)
  const { conversation_id: evaluatorHandle } = await evaluator.json() as { conversation_id: string }
  assert.equal((await customerHttp(base, '__Host-relay-customer=' + evaluatorHandle)).status, 401)
  assert.equal((await customerHttp(base, other.cookie, 'turn', j.request(choice('no_contact')), { 'X-Relay-Conversation': j.current.scope })).status, 401)
  assert.equal((await other.read()).contact, 'ALLOWED')
  const opening = j.current.messages[0]
  assert.equal(opening.direction, 'agent')
  assert.equal((await customerHttp(base, other.cookie, 'ack', { ids: [opening.id] })).status, 200)
  assert.equal((await j.read()).messages[0].direction === 'agent' && (j.current.messages[0] as Extract<Conversation['messages'][number], { direction: 'agent' }>).acknowledged, false)
  assert.equal((await customerHttp(base, j.cookie, 'ack', { ids: [opening.id] })).status, 200)
  assert.deepEqual((await j.read()).messages[0], { ...opening, acknowledged: true })
  const initialReads = (await j.state()).reads
  await Promise.all([j.read(), j.read(), j.read(), j.read()])
  assert.equal((await j.state()).reads, initialReads, 'snapshot polling does not re-fetch from provider')
  assert.equal(j.current.deadline, j.deadline)
  evidence.authorization = { missing: 401, tampered: 401, expired: 401, duplicateCookies: 401, crossOrigin: 403, incorrectType: 400,
    crossTenantAckIsolated: true, crossShipmentIsolated: true, staleTabStopRejected: true, undeliverableBootstrap: 404, operatorPath: 404,
    evaluatorCookieRejected: true, snapshotPollingProviderReads: 0 }

  const fresh = new Date(Date.parse(j.current.dates[0] + 'T00:00:00Z'))
  while (fresh.getUTCDay() !== 0) fresh.setUTCDate(fresh.getUTCDate() + 1)
  const sunday = fresh.toISOString().slice(0, 10)
  assert.ok(j.current.dates.every((date) => new Date(date + 'T00:00:00Z').getUTCDay() !== 0))
  await j.turn({ kind: 'date', value: sunday })
  assert.equal(j.current.draft.date, undefined)
  await j.turn({ kind: 'date', value: '2099-01-01' })
  assert.equal(j.current.draft.date, undefined)
  const first = await j.propose()
  const old = j.current.proposal!.id
  const staleRevision = j.request(choice('confirm'), old)
  const rejection = j.request(choice('reject'), old)
  // The first transport response is intentionally discarded before retry.
  assert.equal((await j.submit(rejection)).status, 200)
  const recovered = good(await j.submit(rejection), 'lost response retry')
  assert.equal(recovered.messages.filter((item) => item.id === rejection.messageId).length, 1)
  assert.equal((await j.submit({ ...rejection, input: choice('confirm') })).status, 409)
  assert.equal((await j.submit(staleRevision)).status, 409)
  assert.equal((await j.read()).proposal, null)
  const date = await j.propose('evening')
  const replacement = j.current.proposal!.id
  assert.notEqual(old, replacement)
  const cross = await other.propose()
  assert.equal(cross, first)
  assert.equal((await other.submit(other.request(choice('confirm'), replacement))).status, 409, 'foreign proposal is rejected without dispatch')
  assert.equal((await other.state()).posts.length, 0)
  assert.equal((await j.submit(j.request(choice('confirm'), old))).status, 409, 'replaced proposal is rejected without dispatch')
  assert.equal((await j.state()).posts.length, 0)
  await j.read()
  const confirm = j.request(choice('confirm'), replacement)
  const alternative = j.request(choice('confirm'), replacement)
  const responses = await Promise.all([j.submit(confirm), j.submit(confirm), j.submit(alternative)])
  assert.ok(responses.some(({ status }) => status === 200))
  const resolved = await j.waitFor('VERIFIED')
  assert.equal(resolved.proposal, null)
  assert.equal(resolved.deadline, j.deadline)
  assert.equal(resolved.messages.filter((item) => item.direction === 'agent' && item.proposalId).length, 0)
  evidence.reschedule = { originalDeadlinePreserved: true, sundayExcluded: true, outsideWindowRejected: true,
    oldPromptWithheld: true, distinctReplacement: true, replayRecovered: true, changedPayload: 409, staleRevision: 409,
    concurrentStatuses: responses.map(({ status }) => status), ...await j.provider('reattempt', { date, slot: 'evening', note: 'Customer-confirmed delivery request' }) }

  const race = await journey(base, token, 'replacement-race', 619)
  await race.propose()
  const contested = race.current.proposal!.id
  await race.state('cooldown')
  const correct = race.request(choice('reject'), contested)
  const confirmContested = race.request(choice('confirm'), contested)
  const [correctionReply, confirmationReply] = await Promise.all([race.submit(correct), race.submit(confirmContested)])
  assert.equal([correctionReply, confirmationReply].filter(({ status }) => status === 200).length, 1)
  assert.equal((await race.state()).posts.length, 0)
  if (confirmationReply.status === 200) {
    await race.read()
    await race.turn(choice('no_contact'))
    await race.waitFor('CANCELLED_BEFORE_DISPATCH')
  } else {
    assert.equal((await race.read()).proposal, null)
    assert.equal((await race.submit(confirmContested)).status, 409)
  }
  assert.ok((await race.state()).posts.every((item) => item.path.endsWith('/opt-out')))
  evidence.correctionRace = { responses: [correctionReply.status, confirmationReply.status], ordinaryProviderPosts: 0 }

  const address = await journey(base, token, 'address', 604)
  for (const pin of ['12', '000000']) {
    const input = { kind: 'address', value: { ...syntheticAddress, pincode: pin } } as const
    if (pin.length !== 6) assert.equal((await address.submit(address.request(input))).status, 400)
    else await address.turn(input)
    assert.equal(address.current.proposal, null)
  }
  const unknownPin = await journey(base, token, 'address-unknown-pin', 615)
  await unknownPin.turn({ kind: 'address', value: { ...syntheticAddress, pincode: '111444' } })
  assert.equal(unknownPin.current.proposal, null)
  assert.equal((await unknownPin.state()).posts.length, 0)
  await address.turn({ kind: 'address', value: syntheticAddress })
  assert.equal(address.current.proposal?.kind, 'address')
  const prompt = address.current.messages.find((item) => item.direction === 'agent' && item.proposalId)
  assert.ok(prompt?.direction === 'agent' && Object.values(syntheticAddress).every((part) => prompt.text.includes(part)))
  await address.confirm()
  await address.waitFor('VERIFIED')
  evidence.address = { invalidPin: 400, unserviceableAndUnknownWithheld: true, exactConfirmation: true, ...await address.provider('address', syntheticAddress) }

  const payment = await journey(base, token, 'payment', 605)
  await payment.turn(choice('prepaid'))
  await payment.confirm()
  const paid = await payment.waitFor('VERIFIED')
  const paymentCopy = paid.messages.flatMap((item) => item.direction === 'agent' ? [item.text] : []).join(' ')
  assert.match(paymentCopy, /Payment remains unconfirmed/iu)
  assert.doesNotMatch(paymentCopy, /https?:\/\//u)
  evidence.payment = { unsupportedLinkWithheld: true, noPaymentCompletionClaim: true, ...await payment.provider('payment-mode', { mode: 'prepaid' }) }

  const refused = await journey(base, token, 'refusal', 606)
  await refused.turn(choice('refuse'))
  assert.equal(refused.current.proposal?.kind, 'rto')
  assert.equal((await refused.state()).posts.length, 0)
  await refused.confirm()
  await refused.waitFor('VERIFIED')
  assert.equal((await refused.state()).posts.filter((item) => item.path.endsWith('/rto')).length, 1)
  const dispute = await journey(base, token, 'not-ordered', 607)
  await dispute.turn({ kind: 'text', text: 'I did not order this.' })
  assert.equal(dispute.current.status, 'needs_human')
  assert.equal((await dispute.state()).posts.length, 0)
  evidence.refusal = { explicitConfirmation: true, providerPosts: 1, disputePosts: 0 }

  const voice = await journey(base, token, 'voice', 608)
  await voice.turn(choice('allow_voice_call'))
  assert.equal(voice.current.voice, 'ALLOWED')
  await voice.turn(choice('no_calls'))
  assert.equal(voice.current.voice, 'SUPPRESSED')
  assert.equal((await voice.submit(voice.request(choice('allow_voice_call')))).status, 409)
  await voice.read()
  assert.equal(voice.current.voice, 'SUPPRESSED')
  assert.equal((await voice.state()).posts.length, 0)
  const stop = await journey(base, token, 'safety', 609)
  await stop.propose()
  await stop.state('cooldown')
  const pending = await stop.confirm()
  assert.ok(['READY', 'DISPATCHING'].includes(pending.command?.status ?? ''))
  assert.equal((await stop.state()).posts.length, 0)
  const pendingRefresh = await stop.read()
  assert.equal(pendingRefresh.command?.status, pending.command?.status)
  await stop.turn(choice('no_contact'))
  const stopped = await stop.waitFor('CANCELLED_BEFORE_DISPATCH')
  assert.equal(stopped.contact, 'SUPPRESSED')
  assert.equal(stopped.proposal, null)
  assert.ok((await stop.state()).posts.every((item) => item.path.endsWith('/opt-out')))
  evidence.protections = { voice: voice.current.voice, voicePosts: 0, stop: stopped.contact, command: stopped.command?.status, pendingRefresh: true,
    ordinaryPostsAfterStop: 0 }

  const owned = await journey(base, token, 'owned', 610)
  await owned.propose()
  await owned.state('takeover')
  assert.equal((await owned.read()).owned, true)
  assert.equal(owned.current.proposal, null)
  assert.equal((await owned.state()).posts.length, 0)
  const silent = await journey(base, token, 'silence', 611)
  await silent.state('remind')
  assert.equal((await silent.read()).messages.filter((item) => item.direction === 'agent').length, 2)
  assert.equal(new Set((await silent.read()).messages.map((item) => item.id)).size, 2)
  await silent.state('expire')
  assert.equal((await silent.read()).status, 'closed_no_reply')
  assert.equal(silent.current.proposal, null)
  evidence.ownershipReminder = { humanTakeover: true, releaseWithoutPost: true, singleReminder: true, noReplyReadOnly: silent.current.readOnly }

  for (const [name, expected, tenant] of [['observed-only', 'OBSERVED', 612], ['no-effect-uncertain', 'WRITE_UNCERTAIN', 613]] as const) {
    const outcome = await journey(base, token, name, tenant)
    await outcome.propose()
    await outcome.confirm()
    const result = await outcome.waitFor(expected, ...(expected === 'WRITE_UNCERTAIN' ? ['NEEDS_HUMAN'] : []))
    assert.equal(result.proposal, null)
    assert.equal((await outcome.state()).posts.length, 1)
    evidence[expected] = { command: result.command?.status, providerPosts: 1 }
  }

  const recovery = await journey(base, token, 'restart', 614)
  await recovery.propose()
  const proposal = recovery.current.proposal!.id
  const openingId = recovery.current.messages[0].id
  good(await customerHttp(base, recovery.cookie, 'ack', { ids: [openingId] }), 'restart acknowledgment')
  const before = await journey(base, token, 'restart-before', 616)
  const beforeDate = await before.propose('morning')
  await before.state('restart-cooldown')
  const beforeTurn = before.request(choice('confirm'), before.current.proposal!.id)
  good(await before.submit(beforeTurn), 'durable admission before restart')
  const ready = await before.state()
  assert.equal(ready.command?.status, 'READY')
  assert.equal(ready.posts.length, 0)
  const after = await journey(base, token, 'restart-abrupt', 617)
  const afterDate = await after.propose('evening')
  const afterTurn = after.request(choice('confirm'), after.current.proposal!.id)
  const outstanding = after.submit(afterTurn).then(({ status }) => status, () => 0)
  let dispatched = await after.state()
  for (let i = 0; dispatched.posts.length === 0 && i < 80; i++) {
    await delay(35)
    dispatched = await after.state()
  }
  assert.equal(dispatched.command?.status, 'DISPATCHING')
  assert.equal(dispatched.posts.length, 1)
  const restart = { cookie: recovery.cookie, voiceCookie: voice.cookie, deadline: recovery.deadline, proposal, openingId,
    cases: [{ cookie: before.cookie, turn: beforeTurn, id: ready.command!.id, deadline: before.deadline, date: beforeDate, slot: 'morning' },
      { cookie: after.cookie, turn: afterTurn, id: dispatched.command!.id, deadline: after.deadline, date: afterDate, slot: 'evening' }] }
  return { evidence, restart, outstanding, cookies: [j.cookie, other.cookie, sibling.cookie, expired, address.cookie, payment.cookie, refused.cookie,
    dispute.cookie, voice.cookie, stop.cookie, owned.cookie, silent.cookie, recovery.cookie, before.cookie, after.cookie, unknownPin.cookie, race.cookie] }
}

export async function resumeCustomer(base: string, token: string, restart: Awaited<ReturnType<typeof verifyCustomer>>['restart']) {
  const state = good(await customerHttp(base, restart.cookie), 'after restart')
  assert.equal(state.deadline, restart.deadline)
  assert.equal(state.proposal?.id, restart.proposal)
  const opening = state.messages.find((item) => item.id === restart.openingId)
  assert.ok(opening?.direction === 'agent' && opening.acknowledged)
  assert.equal((await customerControl(base, token, restart.cookie)).posts.length, 0)
  const voice = good(await customerHttp(base, restart.voiceCookie), 'voice restart')
  assert.equal(voice.voice, 'SUPPRESSED')
  const commands = await Promise.all(restart.cases.map(async ({ cookie, turn, id, deadline, date, slot }) => {
    const receipt = good(await customerHttp(base, cookie, 'turn', turn), 'retry original admitted turn after restart')
    assert.equal(receipt.messages.filter((item) => item.id === turn.messageId).length, 1)
    assert.equal(receipt.deadline, deadline)
    let result = await customerControl(base, token, cookie)
    for (let i = 0; result.command?.status !== 'VERIFIED' && i < 235; i++) {
      await delay(65)
      result = await customerControl(base, token, cookie)
    }
    assert.equal(result.command?.status, 'VERIFIED')
    assert.equal(result.command?.id, id)
    assert.equal(result.posts.length, 1)
    assert.equal(result.posts[0].digest, digest({ date, slot, note: 'Customer-confirmed delivery request' }))
    return { status: result.command.status, posts: 1, exactPayload: true, sameCommand: true }
  }))
  return { originalDeadline: true, exactProposal: true, acknowledgedLogicalMessage: true, suppressedVoice: true, commands }
}
