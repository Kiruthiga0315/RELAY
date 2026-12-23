import assert from 'node:assert/strict'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'esbuild'
import { convertV4MiniflareOptions, Log, LogLevel, Miniflare } from 'miniflare'
import type { Turn } from '../../worker/conversation/contracts'
import type { SyntheticWriteGrant } from '../../worker/commands/synthetic-write-grant'

type View = { ok: true; conversation: { id: string; revision: number; workflowRevision: number; contact: string;
  ownership: string; proposal: { id: string } | null; command: { status: string } | null }; messages: { text: string }[] }
type Refusal = { ok: false; code: string }
type CustomerView = { ok: true; scope: string; revision: number; proposal: { id: string } | null;
  command: { status: string } | null; messages: { text?: string }[] }
type Accounting = {
  phase: string | null; outcome: string | null; paused: boolean;
  starts: { stage: string; ordinal: number; invoked: number | null; status: number | null; result: string | null }[];
  stages: string[];
  commands: { status: string; attempts: number; lock_released: number }[];
}

const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const origin = 'https://d2fx6o52qv8n2b.cloudfront.net'
const entry = resolve(import.meta.dirname, 'synthetic-write-worker.ts')
const expectedStages = ['admission', 'ndr', 'proposal', 'preflight', 'post', 'readback']
const controls = () => randomBytes(32).toString('hex')

async function poll<T>(check: () => Promise<T>, ready: (value: T) => boolean, label: string, limit = 7_000) {
  const until = Date.now() + limit
  let result: T
  do {
    result = await check()
    if (ready(result)) return result
    await delay(20)
  } while (Date.now() < until)
  throw new Error('Synthetic write fixture did not reach ' + label +
    (typeof result === 'object' && result && 'phase' in result ? ' ' + JSON.stringify(result) : ''))
}

function appointment(now: number, offset = 0) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  const options = Array.from({ length: 4 }, (_, i) => new Date(Date.parse(today + 'T00:00:00Z') + i * 86_400_000))
    .filter((date) => date.getUTCDay() !== 0)
  return options[offset].toISOString().slice(0, 10)
}

export async function verifySyntheticWrite(directory: string) {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const { outputFiles } = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'browser',
    external: ['cloudflare:workers'], format: 'esm', logLevel: 'silent' })
  const token = controls()
  const identityKey = controls()
  const encryptionKey = controls()
  const audience = controls()
  let escaped = 0
  const evidence: { case: string; traces: { consumed: number; invoked: number; intercepted: number; posts: number; phases: string[]; decision: string | null }[] }[] = []
  const start = (runtimeAudience = audience) => new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1', port: 0, cf: false, log: new Log(LogLevel.NONE), unsafeObservability: false,
    resourcePersistencePath: join(directory, 'state'), name: 'relay-synthetic-write', compatibilityDate: '2026-12-17',
    modules: [{ type: 'ESModule', path: 'synthetic-write.mjs', contents: outputFiles[0].text }],
    durableObjects: { TENANTS: { className: 'WriteFixture', useSQLite: true } },
    bindings: { CONTROL: token, WRITE_AUDIENCE: runtimeAudience, TENANT_IDENTITY_KEY: identityKey,
      TENANT_ENCRYPTION_KEY: encryptionKey, TMS_MUTATIONS_ENABLED: 'true', CUSTOMER_ENABLED: 'true' },
    outboundService: async () => { escaped++; return new Response(null, { status: 503 }) },
  }))
  let runtime = start()
  let address = await runtime.ready

  function fixture(name: string, mode = '') {
    const credential = 'fixture-reattempt-' + name
    const tenant = createHmac('sha256', Buffer.from(identityKey, 'hex'))
      .update(JSON.stringify(['relay:tenant:v1', credential])).digest('hex')
    const now = Date.now()
    const date = appointment(now)
    const awb = 'fixture-reattempt-' + name + '-awb'
    const bytes = JSON.stringify({ date, slot: 'morning', note: 'Customer-confirmed delivery request' })
    const grant: SyntheticWriteGrant = { purpose: 'relay-synthetic-reattempt-v1', authorizationId: randomUUID(),
      audience, tenant, credentialFingerprint: digest(credential), awb, origin, date, slot: 'morning', commandId: randomUUID(),
      idempotencyKey: randomUUID(), bodyHash: digest(bytes), bodyBytes: Buffer.byteLength(bytes),
      issuedAt: now - 1_000, expiresAt: now + 300_000, maxStarts: 8 }
    const forbidden = [token, identityKey, encryptionKey, audience, credential, awb, grant.credentialFingerprint, grant.idempotencyKey,
      grant.authorizationId, grant.bodyHash, tenant, 'synthetic-unprojected-timeline-marker', 'unknown-provider-event']
    async function call<T>(path: string, body = {}, ledger = false): Promise<T> {
      const result = await fetch(new URL('/' + path, address), { method: 'POST', headers: {
        Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
      }, body: JSON.stringify({ name, ...body }), signal: AbortSignal.timeout(8_000) })
      assert.equal(result.status, 200, path)
      const text = await result.text()
      // AWB contains the synthetic credential as a prefix. Neither is allowed in any response.
      for (const value of forbidden) assert.ok(!text.includes(value), 'Private fixture value in response')
      if (ledger) assert.ok(!text.includes(grant.commandId) && !text.includes(grant.date), 'Private command material in accounting')
      return JSON.parse(text) as T
    }
    const grantDigest = (data: unknown) => digest(JSON.stringify(data))
    const activate = (data = grant, approval = grantDigest(data)) => call<boolean>('activate', { grant: data, digest: approval, mode })
    const inspect = () => call<Accounting>('inspect', {}, true)
    const open = (target = awb) => call<View | Refusal>('open', { awb: target })
    const get = (id: string) => call<View>('get', { id })
    let cookie: string | undefined
    const customerCookie = async (id: string) => cookie ??= await call<string>('customer-bootstrap', { id })
    const makeTurn = (view: View, input: Turn['input'], replyTo = view.conversation.proposal?.id): Turn =>
      ({ id: view.conversation.id, messageId: randomUUID(),
        expectedRevision: view.conversation.revision, replyTo, input })
    async function send({ id, ...turn }: Turn): Promise<View | Refusal> {
      const cookie = await customerCookie(id)
      const view = await call<CustomerView | Refusal>('customer-read', { cookie })
      if (!view.ok) return view
      const result = await call<CustomerView | Refusal>('customer-turn', { cookie, scope: view.scope, customer: turn })
      return result.ok ? get(id) : result
    }
    function success(view: View | Refusal): View {
      if (!view.ok) throw new Error('Fixture workflow denied: ' + view.code)
      return view
    }
    async function proposal() {
      const first = success(await open())
      const dated = success(await send(makeTurn(first, { kind: 'date', value: grant.date })))
      return send(makeTurn(dated, { kind: 'slot', value: grant.slot }))
    }
    async function confirm(view: View) { return send(makeTurn(view, { kind: 'choice', value: 'confirm' })) }
    async function workflow() {
      assert.equal(await activate(), true)
      const view = success(await proposal())
      assert.ok(view.conversation.proposal)
      assert.match(view.messages.map(({ text }) => text).join(' '), /morning/u)
      const confirmed = success(await confirm(view))
      assert.equal(confirmed.conversation.command?.status, 'READY')
      return view
    }
    const waitStatus = (status: string, limit?: number) =>
      poll(inspect, (snapshot) => snapshot.commands[0]?.status === status, name + ' ' + status, limit)
    const paused = () => poll(inspect, (snapshot) => snapshot.paused, name + ' pause')
    return { grant, credential, awb, call, activate, inspect, open, get, makeTurn, send, confirm, success, proposal, workflow, waitStatus, paused, customerCookie }
  }
  type Fixture = ReturnType<typeof fixture>
  function trace(accounting: Accounting, consumed: number, invoked: number, posts: number) {
    assert.equal(accounting.starts.length, consumed)
    assert.equal(accounting.starts.filter((item) => item.invoked !== null).length, invoked)
    assert.equal(accounting.stages.filter((item) => item === 'post').length, posts)
    assert.ok(accounting.starts.every((item, index) => item.ordinal === index + 1))
    return { consumed, invoked, intercepted: accounting.stages.length, posts, phases: accounting.starts.map((item) => item.stage),
      decision: accounting.commands[0]?.status ?? accounting.phase }
  }
  async function done(caseId: string, test: Fixture, consumed: number, invoked: number, posts: number) {
    const sample = trace(await test.inspect(), consumed, invoked, posts)
    const row = evidence.find((item) => item.case === caseId)
    if (row) row.traces.push(sample)
    else evidence.push({ case: caseId, traces: [sample] })
  }

  try {
    const happy = fixture('happy')
    const view = await happy.workflow()
    const pending = await happy.waitStatus('RESPONSE_UNVERIFIED')
    assert.equal(pending.starts.length, 5)
    assert.match((await happy.get(view.conversation.id)).messages.map(({ text }) => text).join(' '), /verification is pending/u)
    const observed = await happy.waitStatus('OBSERVED')
    assert.deepEqual(observed.starts.map((item) => item.stage), expectedStages)
    assert.equal(observed.commands[0].lock_released, 0)
    assert.match((await happy.get(view.conversation.id)).messages.map(({ text }) => text).join(' '), /could not attribute/u)
    await done('S01', happy, 6, 6, 1)

    const auth = fixture('denied')
    const wrong = '0'.repeat(64)
    assert.equal(await auth.activate(auth.grant, wrong), false)
    for (const changes of [{ tenant: wrong }, { audience: wrong }, { credentialFingerprint: wrong }, { bodyHash: wrong },
      { purpose: 'APPROVE_PHASE_02F2B_READ_ONLY' }, { maxStarts: 9 }, { bodyBytes: auth.grant.bodyBytes + 1 },
      { origin: 'https://example.invalid' }, { awb: 'unapproved-shipment' }, { expiresAt: auth.grant.issuedAt + 1 }]) {
      assert.equal(await auth.activate({ ...auth.grant, ...changes } as SyntheticWriteGrant), false)
    }
    assert.equal((await auth.open()).ok, false)
    assert.equal(await auth.activate(), true)
    assert.equal((await auth.open('fixture-reattempt-wrong-awb')).ok, false)
    assert.equal(await auth.activate({ ...auth.grant, authorizationId: randomUUID() }), false)
    await done('S02', auth, 0, 0, 0)

    const command = fixture('command', 'pause-post')
    assert.equal(await command.activate(), true)
    const proposed = command.success(await command.proposal())
    const stale = command.makeTurn(proposed, { kind: 'choice', value: 'confirm' }, randomUUID())
    assert.equal((await command.send(stale)).ok, false)
    assert.equal((await command.get(proposed.conversation.id)).conversation.command, null)
    const current = await command.get(proposed.conversation.id)
    const confirmation = command.makeTurn(current, { kind: 'choice', value: 'confirm' })
    await Promise.all([command.send(confirmation), command.send(confirmation),
      command.send({ ...confirmation, messageId: randomUUID() })])
    await command.paused()
    for (const change of ['id', 'key', 'body']) assert.equal(await command.call('second-post', { change }), 'not_dispatched')
    assert.equal((await command.inspect()).commands.length, 1)
    await command.call('resume')
    await command.waitStatus('OBSERVED')
    await done('S03', command, 6, 6, 1)
    const declined = fixture('explicit-rejection')
    assert.equal(await declined.activate(), true)
    const declinedProposal = declined.success(await declined.proposal())
    const decline = declined.success(await declined.send(declined.makeTurn(declinedProposal, { kind: 'choice', value: 'reject' })))
    assert.equal(decline.conversation.command, null)
    assert.equal((await declined.confirm(declinedProposal)).ok, false)
    await done('S03', declined, 3, 3, 0)
    for (const [name, input] of [['wrong-date', { kind: 'date', value: appointment(Date.now(), 1) }],
      ['wrong-slot', { kind: 'slot', value: 'evening' }]] as const) {
      const test = fixture(name)
      assert.equal(await test.activate(), true)
      const first = test.success(await test.open())
      const initial: Turn['input'] = input.kind === 'date' ? input : { kind: 'date', value: test.grant.date }
      const second: Turn['input'] = input.kind === 'slot' ? input : { kind: 'slot', value: 'morning' }
      const drafted = test.success(await test.send(test.makeTurn(first, initial)))
      assert.equal(test.success(await test.send(test.makeTurn(drafted, second))).conversation.proposal, null)
      await done('S03', test, 2, 2, 0)
    }

    await Promise.all(['wire-endpoint', 'wire-origin', 'wire-tenant', 'wire-query', 'wire-awb', 'wire-redirect',
      'wire-header', 'wire-method', 'wire-content-type', 'redirect-same', 'redirect-cross'].map(async (mode) => {
      const test = fixture(mode, mode)
      await test.workflow()
      const redirect = mode.startsWith('redirect')
      await test.waitStatus(redirect ? 'NEEDS_HUMAN' : 'CANCELLED_BEFORE_DISPATCH')
      await done('S04', test, redirect ? 5 : 4, redirect ? 5 : 4, Number(redirect))
    }))

    await Promise.all(['foreign-admission', 'missing-admission', 'ineligible-admission', 'opted-admission',
      'ndr-foreign', 'ndr-duplicate', 'ndr-conflict', 'ndr-page', 'wire-page'].map(async (mode) => {
      const test = fixture(mode, mode)
      assert.equal(await test.activate(), true)
      assert.equal(await test.call('second-post'), 'not_dispatched')
      assert.equal((await test.open()).ok, false)
      const starts = mode.startsWith('ndr-') ? 2 : 1
      assert.equal((await test.open()).ok, false)
      await done('S05', test, starts, starts, 0)
    }))
    for (const mode of ['preflight-populated', 'preflight-missing']) {
      const preflight = fixture(mode, mode)
      await preflight.workflow()
      await preflight.waitStatus('CANCELLED_BEFORE_DISPATCH')
      await done('S05', preflight, 4, 4, 0)
    }

    const race = fixture('concurrent-budget', 'race-eighth')
    await race.workflow()
    await poll(race.inspect, (value) => value.starts.length === 7 && value.starts.at(-1)?.result !== null, 'seven consumed starts')
    await Promise.all(Array.from({ length: 12 }, () => race.call('race-readback')))
    const eighth = await race.paused()
    assert.equal(eighth.starts.length, 8)
    assert.equal(eighth.starts.at(-1)?.invoked, null)
    await Promise.all(Array.from({ length: 20 }, () => race.call('race-readback')))
    await race.call('resume')
    await race.waitStatus('OBSERVED')
    await Promise.all(Array.from({ length: 20 }, () => race.call('race-readback')))
    await done('S06', race, 8, 8, 1)

    const timeout = fixture('post-timeout', 'post-timeout')
    await timeout.workflow()
    await poll(timeout.inspect, (value) => value.stages.includes('post'), 'first POST invocation')
    assert.equal(await timeout.call('second-post'), 'not_dispatched')
    await timeout.waitStatus('WRITE_UNCERTAIN')
    assert.equal(await timeout.call('second-post'), 'not_dispatched')
    await timeout.waitStatus('OBSERVED')
    assert.equal(await timeout.call('second-post'), 'not_dispatched')
    await done('S07', timeout, 6, 6, 1)

    await Promise.all(['delayed', 'never-visible'].map(async (mode) => {
      const test = fixture(mode, mode)
      await test.workflow()
      await test.waitStatus(mode === 'delayed' ? 'OBSERVED' : 'NEEDS_HUMAN')
      await done('S08', test, 8, 8, 1)
    }))

    await Promise.all(['readback-500', 'post-429', 'post-network', 'stale-reservation-post'].map(async (mode) => {
      const test = fixture(mode, mode)
      await test.workflow()
      const okay = mode !== 'stale-reservation-post'
      await test.waitStatus(okay ? 'OBSERVED' : 'NEEDS_HUMAN')
      const count = mode === 'readback-500' ? 7 : okay ? 6 : 5
      await done('S09', test, count, mode === 'stale-reservation-post' ? 4 : count, Number(mode !== 'stale-reservation-post'))
    }))

    await Promise.all(['fail-claim-post', 'fail-sync-post', 'fail-invoked-post', 'rollback-readback'].map(async (mode) => {
      const test = fixture(mode, mode)
      await test.workflow()
      await test.waitStatus(mode === 'fail-claim-post' ? 'CANCELLED_BEFORE_DISPATCH' : 'NEEDS_HUMAN')
      const rolled = mode === 'rollback-readback'
      const account = await test.inspect()
      if (rolled) assert.equal(account.starts.at(-1)?.result, null)
      await done('S10', test, rolled ? 6 : mode === 'fail-claim-post' ? 4 : 5, rolled ? 6 : 4,
        Number(rolled || mode === 'fail-invoked-post'))
    }))

    const restart = fixture('restart-charge', 'pause-post')
    await restart.workflow()
    assert.equal((await restart.paused()).starts.at(-1)?.stage, 'post')
    await runtime.dispose()
    runtime = start(controls())
    address = await runtime.ready
    assert.equal((await auth.open()).ok, false)
    await done('S02', auth, 0, 0, 0)
    await runtime.dispose()
    runtime = start()
    address = await runtime.ready
    await race.call('race-readback')
    await done('S06', race, 8, 8, 1)
    assert.equal(await restart.call('second-post'), 'not_dispatched')
    await restart.waitStatus('NEEDS_HUMAN', 23_000)
    await done('S10', restart, 8, 7, 0)

    const expired = fixture('expire-post', 'expire-post')
    await expired.workflow()
    await expired.waitStatus('NEEDS_HUMAN')
    await done('S11', expired, 5, 4, 0)
    for (const shift of [-120_000, 900_000, 0]) {
      const test = fixture(shift < 0 ? 'clock-regression' : shift ? 'expired-before-start' : 'exact-expiry')
      assert.equal(await test.activate(), true)
      await test.call('shift', { shift, exactExpiry: shift === 0 })
      assert.equal((await test.open()).ok, false)
      await test.call('shift', { shift: 0 })
      assert.equal((await test.open()).ok, false)
      await done('S11', test, 0, 0, 0)
    }
    await Promise.all(['stop', 'takeover'].flatMap((mode) => [false, true].map(async (after) => {
      const test = fixture(mode + (after ? '-after' : '-before'), after ? 'pause-post-response' : 'pause-post')
      const opened = await test.workflow()
      await test.paused()
      const current = await test.get(opened.conversation.id)
      if (mode === 'stop') {
        const stopped = test.success(await test.send(test.makeTurn(current, { kind: 'choice', value: 'no_contact' })))
        assert.equal(stopped.conversation.contact, 'SUPPRESSED')
      } else {
        const human = await test.call<{ ok: boolean }>('takeover', { id: current.conversation.id, revision: current.conversation.workflowRevision })
        assert.equal(human.ok, true)
      }
      await test.call('resume')
      await test.waitStatus(after ? 'OBSERVED' : 'NEEDS_HUMAN')
      const final = await test.get(opened.conversation.id)
      if (mode === 'stop') assert.equal(final.conversation.contact, 'SUPPRESSED')
      else assert.equal(final.conversation.ownership, 'human')
      assert.deepEqual(final.messages, [])
      await done('S11', test, after ? 6 : 5, after ? 6 : 4, Number(after))
    })))
    const staleLease = fixture('stale-lease', 'pause-post')
    await staleLease.workflow()
    await staleLease.paused()
    await staleLease.call('expire-lease')
    await staleLease.call('resume')
    await staleLease.waitStatus('NEEDS_HUMAN')
    await done('S11', staleLease, 8, 7, 0)

    const conflict = fixture('conflict', 'conflict')
    await conflict.workflow()
    await conflict.waitStatus('NEEDS_HUMAN')
    await done('S12', conflict, 6, 6, 1)
    await delay(400)
    assert.equal((await timeout.inspect()).commands[0].status, 'OBSERVED')
    await done('S12', timeout, 6, 6, 1)
    const lateRead = fixture('late-readback', 'readback-late')
    await lateRead.workflow()
    await lateRead.waitStatus('OBSERVED')
    await delay(900)
    assert.equal((await lateRead.inspect()).commands[0].status, 'OBSERVED')
    await done('S12', lateRead, 7, 7, 1)

    assert.equal((await happy.call<Refusal>('generic-read', { awb: happy.awb })).ok, false)
    for (const path of ['legacy-replay', 'synthetic-replay']) assert.equal((await happy.call<Refusal>(path, { id: happy.grant.commandId })).ok, false)
    assert.equal(await happy.call('second-post'), 'not_dispatched')
    const customer = fixture('customer-boundary')
    assert.equal(await customer.activate(), true)
    const customerProposal = customer.success(await customer.proposal())
    const cookie = await customer.customerCookie(customerProposal.conversation.id)
    const customerView = await customer.call<CustomerView>('customer-read', { cookie })
    assert.ok(customerView.ok && customerView.proposal)
    const confirmTurn = { messageId: randomUUID(), expectedRevision: customerView.revision,
      replyTo: customerView.proposal.id, input: { kind: 'choice', value: 'confirm' } }
    assert.equal((await customer.call<Refusal>('turn', { turn: { ...confirmTurn, id: customerProposal.conversation.id } })).code, 'INELIGIBLE')
    const forged = cookie.slice(0, -1) + (cookie.endsWith('0') ? '1' : '0')
    for (const invalid of [{ cookie: forged, scope: customerView.scope }, { cookie, scope: randomUUID() }]) {
      assert.equal((await customer.call<Refusal>('customer-turn', { ...invalid, customer: confirmTurn })).code, 'UNAUTHORIZED')
    }
    assert.equal((await customer.inspect()).starts.length, 3)
    assert.equal((await customer.call<CustomerView>('customer-turn', { cookie, scope: customerView.scope, customer: confirmTurn })).ok, true)
    await customer.waitStatus('OBSERVED')
    const customerOutcome = await customer.call<CustomerView>('customer-read', { cookie })
    assert.match(customerOutcome.messages.map(({ text }) => text).join(' '), /could not attribute/u)
    await done('S13', customer, 6, 6, 1)
    const anonymous = await fetch(new URL('/inspect', address), { method: 'POST' })
    assert.equal(anonymous.status, 404)
    assert.equal(escaped, 0)
    await done('S13', happy, 6, 6, 1)
    return { cases: evidence.sort((a, b) => a.case.localeCompare(b.case)), escaped }
  } finally { await runtime.dispose() }
}
