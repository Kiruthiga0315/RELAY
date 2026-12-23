import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { customerControl, customerHttp, setupCustomer } from './customer.ts'
import type { Conversation, Input, Turn } from '../../src/customer/api.ts'

const entry = '/api/eval/conversations'
const key = (tenant: number) => 'synthetic-relay-runtime-conversation-key-' + tenant
const challenge = /CONFIRM [0-9a-f]{16}/u
const choice = (value: Extract<Input, { kind: 'choice' }>['value']): Input => ({ kind: 'choice', value })

export async function verifySharedRecovery(base: string, controlToken: string) {
  const evidence: Record<string, unknown> = {}
  const handles: string[] = [], cookies: string[] = [], responseTimes: number[] = []
  async function evaluate(path: string, body: object) {
    const start = performance.now()
    const response = await fetch(base + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(18000),
    })
    const data = await response.json() as { conversation_id?: string; messages?: { text: string }[]; error?: string }
    responseTimes.push(Math.round(performance.now() - start))
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer')
    if (response.ok) {
      assert.deepEqual(Object.keys(data).sort(), path === entry ? ['conversation_id', 'messages'] : ['messages'])
      assert.ok(data.messages?.every((item) => Object.keys(item).length === 1 && typeof item.text === 'string'))
    } else {
      assert.deepEqual(Object.keys(data), ['error'])
    }
    return { status: response.status, data, text: data.messages?.map((item) => item.text).join('\n') ?? '' }
  }

  async function journey(name: string, tenant: number) {
    const init = () => evaluate(entry, { awb: 'cmd-conv-customer-' + name, tms_api_key: key(tenant) })
    const [cookie, first, duplicate] = await Promise.all([
      setupCustomer(base, controlToken, name, tenant), init(), init(),
    ])
    assert.equal(first.status, 200, name + ' evaluator initialization')
    assert.equal(duplicate.status, 200)
    assert.ok(first.data.conversation_id)
    assert.equal(duplicate.data.conversation_id, first.data.conversation_id)
    const handle = first.data.conversation_id
    handles.push(handle)
    cookies.push(cookie)
    const send = (text: string) => evaluate(entry + '/' + handle + '/messages', { text })
    const provider = (action?: string) => customerControl(base, controlToken, cookie, action)
    const read = async () => {
      const response = await customerHttp(base, cookie)
      assert.equal(response.status, 200, name + ' customer access')
      return response.data
    }
    const original = await read()
    function turn(snapshot: Conversation, input: Input, replyTo?: string): Turn {
      return { messageId: randomUUID(), expectedRevision: snapshot.revision, input, replyTo }
    }
    const submit = (request: Turn) => customerHttp(base, cookie, 'turn', request)
    async function step(input: Input, replyTo?: string) {
      const result = await submit(turn(await read(), input, replyTo))
      assert.equal(result.status, 200, name + ' customer turn')
      return result.data
    }
    async function propose(slot: 'morning' | 'afternoon' | 'evening') {
      await step({ kind: 'date', value: original.dates[0] })
      const snapshot = await step({ kind: 'slot', value: slot })
      assert.equal(snapshot.proposal?.kind, 'reattempt')
      return snapshot
    }
    async function terminal(expected: string, slot: string) {
      for (let i = 0; i < 140; i++) {
        const snapshot = await read()
        if (snapshot.command?.status === expected) {
          assert.equal(snapshot.deadline, original.deadline)
          const providerState = await provider()
          const payload = { date: original.dates[0], slot, note: 'Customer-confirmed delivery request' }
          assert.equal(providerState.posts.length, 1)
          assert.ok(providerState.posts[0].path.endsWith('/reattempt'))
          assert.equal(providerState.posts[0].digest, createHash('sha256').update(JSON.stringify(payload)).digest('hex'))
          return { command: expected, outcomeEvidence: providerState.command?.evidence, gets: providerState.reads,
            ndrGets: providerState.ndrReads, posts: 1, payload }
        }
        await delay(60)
      }
      assert.fail(name + ' never reached ' + expected)
    }
    return { init, send, original, read, step, propose, terminal, provider, turn, submit, handle, duplicateHandle: true }
  }

  const replace = await journey('shared-replacement', 640)
  const opened = await replace.provider()
  const repeated = await replace.init()
  assert.equal(repeated.data.conversation_id, replace.handle)
  assert.equal((await replace.provider()).ndrReads, opened.ndrReads, 'duplicate admission does not repeat provider scan')
  const first = await replace.propose('morning')
  assert.equal(first.deadline, replace.original.deadline)
  const late = replace.turn(first, choice('confirm'), first.proposal!.id)
  const initialChallenge = challenge.exec((await replace.send('Yes')).text)?.[0]
  assert.ok(initialChallenge, 'bare reply receives exact challenge when first shown in evaluator')
  const correction = await replace.send('Not morning, afternoon please.')
  assert.equal(correction.status, 200)
  const freshChallenge = challenge.exec(correction.text)?.[0]
  assert.ok(freshChallenge && freshChallenge !== initialChallenge)
  assert.equal((await replace.read()).proposal, null, 'customer does not redisplay stale or evaluator-only confirmation')
  assert.equal((await replace.submit(late)).status, 409)
  assert.match((await replace.send(initialChallenge)).text, /afternoon/iu)
  assert.equal((await replace.provider()).posts.length, 0)
  await replace.provider('cooldown')
  const accepted = await replace.send(freshChallenge)
  assert.equal(accepted.status, 200)
  assert.match(accepted.text, /processing|pending/iu)
  const whileQueued = await replace.read()
  assert.ok(['READY', 'DISPATCHING'].includes(whileQueued.command?.status ?? ''))
  assert.equal(whileQueued.proposal, null)
  assert.equal((await replace.provider()).posts.length, 0)
  evidence.evaluatorReplacesCustomer = { duplicateHandle: true, noRescanOnRetry: true, staleCustomer: 409, oldCodePosts: 0,
    pendingVisibleViaCustomer: whileQueued.command?.status, ...await replace.terminal('VERIFIED', 'afternoon') }

  const race = await journey('shared-race', 641)
  assert.equal((await race.send('Please deliver ' + race.original.dates[0] + ' morning')).status, 200)
  // Once the customer submits a correction, the old evaluator affirmative cannot bind it.
  const corrected = await race.step({ kind: 'slot', value: 'evening' })
  assert.ok(corrected.proposal)
  const stale = await race.send('Yes')
  const code = challenge.exec(stale.text)?.[0]
  assert.ok(code)
  assert.match(stale.text, /evening/iu)
  assert.equal((await race.provider()).posts.length, 0)
  const [customerReply, evaluatorReply] = await Promise.all([
    race.submit(race.turn(corrected, choice('confirm'), corrected.proposal.id)), race.send(code),
  ])
  assert.ok([200, 409].includes(customerReply.status) && [200, 409].includes(evaluatorReply.status))
  assert.ok(customerReply.status === 200 || evaluatorReply.status === 200)
  evidence.customerReplacesEvaluator = { staleAffirmativePosts: 0, raceStatuses: [customerReply.status, evaluatorReply.status],
    ...await race.terminal('VERIFIED', 'evening') }

  for (const [protect, name, tenant] of [['stop', 'shared-stop', 642], ['takeover', 'shared-owned', 643], ['expire', 'shared-expired', 644]] as const) {
    const session = await journey(name, tenant)
    await session.propose('morning')
    const asked = await session.send('Yes')
    assert.ok(challenge.test(asked.text))
    if (protect === 'stop') await session.step(choice('no_contact'))
    else await session.provider(protect)
    const protectedView = await session.read()
    assert.equal(protectedView.proposal, null)
    if (protect === 'stop') assert.equal(protectedView.contact, 'SUPPRESSED')
    else if (protect === 'takeover') assert.equal(protectedView.owned, true)
    else assert.equal(protectedView.readOnly, true)
    const result = await session.send(challenge.exec(asked.text)![0])
    assert.ok(result.status === 200 || result.status === 409)
    if (result.status === 200) assert.deepEqual(result.data.messages, [])
    const repeated = await session.init()
    assert.equal(repeated.data.conversation_id, session.handle)
    assert.deepEqual(repeated.data.messages, [])
    assert.equal((await session.read()).deadline, protectedView.deadline)
    assert.ok((await session.provider()).posts.every((post) => post.path.endsWith('/opt-out')))
    evidence[protect] = { repeatSameHandle: true, noRevivedProposal: true, ordinaryPosts: 0, deadlinePreserved: true }
  }

  const observed = await journey('shared-observed-only', 645)
  await observed.send('Please deliver ' + observed.original.dates[0] + ' morning')
  const unattributed = await observed.send('Yes')
  assert.match(unattributed.text, /could not attribute/iu)
  const verified = await observed.terminal('OBSERVED', 'morning')
  const read = await observed.read()
  assert.equal(read.command?.status, 'OBSERVED')
  assert.equal(read.proposal, null)
  const observedRepeat = await observed.init()
  assert.equal(observedRepeat.data.conversation_id, observed.handle)
  assert.deepEqual(observedRepeat.data.messages, [])
  assert.equal((await observed.provider()).posts.length, 1)
  evidence.observed = { ...verified, bothAdaptersObserved: true, noReopening: true }

  const paged = await journey('shared-ndr-paged', 646)
  assert.ok((await paged.provider()).ndrReads >= 2)
  assert.equal((await paged.provider()).posts.length, 0)
  evidence.completePagination = { ndrGets: (await paged.provider()).ndrReads, duplicateEventDeduped: true, providerPosts: 0 }
  for (const [variant, expected, tenant] of [['incomplete', 502, 647], ['distinct', 422, 648]] as const) {
    const result = await evaluate(entry, { awb: 'cmd-conv-customer-shared-ndr-' + variant, tms_api_key: key(tenant) })
    assert.equal(result.status, expected)
    assert.equal(result.data.conversation_id, undefined)
    evidence[variant] = { status: result.status, admitted: false }
  }

  const invalid = await Promise.all([450, 451, 452].map((tenant) => evaluate(entry, {
    awb: 'cmd-conv-customer-shared-invalid', tms_api_key: key(tenant),
  })))
  assert.ok(invalid.every(({ status, data }) => status === 502 && data.error === 'PROVIDER_UNAVAILABLE'))
  const allocation = await fetch(base + '/__runtime/rejected-evaluator-credentials', {
    method: 'POST', headers: { Authorization: 'Bearer ' + controlToken }, signal: AbortSignal.timeout(8000),
  })
  assert.equal(allocation.status, 200)
  const rows = await allocation.json()
  assert.deepEqual(rows, { tenantBindings: 3, recoveryRows: 0 })
  evidence.invalidCredentials = { attempts: invalid.length, statuses: invalid.map(({ status }) => status), publicSessionsIssued: 0,
    tenantBindings: 3, recoveryRows: 0 }

  const durations = [...responseTimes].sort((a, b) => a - b)
  const size = durations.length
  const timing = { samples: size, minMs: durations[0], medianMs: (durations[(size - 1) >> 1] + durations[size >> 1]) / 2,
    p95Ms: durations[Math.ceil(.95 * size) - 1], maxMs: durations[size - 1] }
  return { evidence, timing, handles, cookies }
}
