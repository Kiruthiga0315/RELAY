import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { access, readFile, realpath } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { startSyntheticVerification } from '../../scripts/native-verification.ts'
import { credentialRef, manifestDigest, manifestSchema, type Manifest } from '../../verification/manifest.ts'

type Worker = Awaited<ReturnType<typeof startSyntheticVerification>>
type Attempt = { op: string; ordinal: number; consumedAt: number; invokedAt: number | null; status: number | null; error: string | null }
type Result = {
  ok: boolean; code?: string; fixtureInvocations?: number
  evidence?: {
    starts: Attempt[]
    operations: { operation: string; state: { state: string; code: string | null } | null;
      limits: { total: number; remainingTotal: number; remainingOp: number } }[]
  }
}
type Entry = { manifest: Manifest; fixture?: string }
type Evidence = Record<string, unknown>

function authorization(steps = 3, cap: 1 | 2 | 3 = 3, total?: number): Manifest {
  const awb = 'relay-verify-synthetic-slice'
  const issuedAt = Date.now()
  return manifestSchema.parse({
    version: 1, mode: 'synthetic', authorizationId: randomUUID(), issuedAt, expiresAt: issuedAt + 600_000,
    credentialRef, awb, operations: [
      { id: 'A01', method: 'GET', path: '/v1/shipments/' + awb, query: {}, body: null, maxStarts: cap, requires: [] },
      { id: 'B01', method: 'GET', path: '/v1/ndr', query: { status: 'open', page: 1, per_page: 50, awb }, body: null,
        maxStarts: cap, requires: ['A01'] },
      { id: 'C01', method: 'LOCAL', path: null, query: {}, body: null, maxStarts: 0, requires: ['A01', 'B01'] },
    ].slice(0, steps),
    maxTotalStarts: total ?? Math.min(steps, 2) * cap, attemptTimeoutMs: 2000, operationTimeoutMs: 6000,
    ratePolicy: 'relay-default-27-per-minute',
  })
}

async function start(directory: string, entries: Entry[], interception = true) {
  const approvals = await Promise.all(entries.map(({ manifest }) => manifestDigest(manifest)))
  const fixtures = Object.fromEntries(entries.flatMap(({ fixture }, index) => fixture ? [[approvals[index], fixture]] : []))
  return startSyntheticVerification(directory, approvals, fixtures, interception)
}
const wire = (manifest: Manifest, operation = 'A01') => ({ mode: 'synthetic', credentialRef, manifest, operation })
const run = async (worker: Worker, manifest: Manifest, operation = 'A01') => worker.request('run', wire(manifest, operation)) as Promise<Result>
const inspect = async (worker: Worker, manifest: Manifest) => worker.request('status', wire(manifest)) as Promise<Result>

export async function verifyNativeRunner(directory: string) {
  directory = join(await realpath(dirname(directory)), basename(directory))
  const results: Evidence[] = []
  function evidence(scenario: string, expected: string, before: number, after: Result, persistence = 'same Worker and SQLite state') {
    const report = after.evidence
    const starts = report?.starts ?? []
    results.push({ scenario, expected, actual: after.code ?? (after.ok ? 'ACCEPTED' : 'DENIED'),
      allowance: { consumedBefore: before, consumedAfter: starts.length,
        remaining: report?.operations[0]?.limits.remainingTotal ?? null },
      interceptedFetches: starts.filter(({ invokedAt }) => invokedAt !== null).length,
      syntheticRequests: after.fixtureInvocations ?? 0, persistedOperations: report?.operations ?? [],
      attempts: starts, persistence, verdict: 'PASS' })
  }
  async function expectDenial(worker: Worker, manifest: Manifest, id: string, code: string, scenario: string, count = 0) {
    const before = await inspect(worker, manifest)
    assert.equal(before.evidence?.starts.length ?? 0, count)
    assert.equal(before.fixtureInvocations ?? 0, count)
    const response = await run(worker, manifest, id)
    assert.equal(response.code, code)
    const after = await inspect(worker, manifest)
    assert.equal(after.evidence?.starts.length ?? 0, count)
    assert.equal(after.fixtureInvocations ?? 0, count)
    evidence(scenario, code, count, { ...after, code })
  }

  const valid = authorization()
  const single = authorization(1, 1)
  const expired = { ...authorization(), issuedAt: Date.now() - 10000, expiresAt: Date.now() - 1 }
  const wrongWire = [
    'wrong-credential','wrong-shipment','wrong-method','wrong-endpoint','wrong-origin','unexpected-query','unauthorized-post',
    'encoded-scope','duplicate-query','wrong-port','follow-redirect','method-override',
  ].map((fixture) => ({ manifest: authorization(1), fixture }))
  const a = join(directory, 'authorization')
  let worker = await start(a, [{manifest: valid},{manifest: single},{manifest: expired}, ...wrongWire])
  try {
    const base = wire(valid)
    const malformed: [string, unknown][] = [
      ['missing manifest', { ...base, manifest: undefined }],
      ['unknown version', { ...base, manifest: { ...valid, version: 2 } }],
      ['unknown operation', { ...base, operation: 'B02a' }],
      ['duplicate operation', { ...base, manifest: { ...valid, operations: [valid.operations[0], valid.operations[0]] } }],
      ['unknown field', { ...base, manifest: { ...valid, unapproved: 'field' } }],
      ['invalid timestamp', { ...base, manifest: { ...valid, issuedAt: valid.expiresAt } }],
      ['fractional cap', { ...base, manifest: { ...valid, maxTotalStarts: 2.5 } }],
      ['excessive cap', { ...base, manifest: { ...valid, maxTotalStarts: 7 } }],
      ['negative allowance', { ...base, manifest: { ...valid, maxTotalStarts: -1 } }],
      ['wrong credential reference', { ...base, credentialRef: 'foreign' }],
      ['missing mode', { ...base, mode: undefined }],
      ['unknown mode', { ...base, mode: 'unknown' }],
      ['future live locked', { ...base, mode: 'live', manifest: { ...valid, mode: 'live' } }],
      ['manifest path traversal', { ...base, manifest: { ...valid, operations: [{ ...valid.operations[0], path: '/v1/shipments/../x' }] } }],
      ['credentials in manifest endpoint', { ...base, manifest: { ...valid, operations: [{ ...valid.operations[0],
        path: 'https://synthetic-user@invalid.test/v1/shipments' }] } }],
    ]
    const initial = await inspect(worker, valid)
    assert.equal(initial.fixtureInvocations, 0)
    for (const [label, value] of malformed) {
      const result = await worker.request('run', value) as Result
      assert.equal(result.code, 'INVALID_AUTHORIZATION', label)
      const after = await inspect(worker, valid)
      assert.equal(after.fixtureInvocations, 0, label)
      assert.equal(after.evidence, undefined)
      evidence(label, 'INVALID_AUTHORIZATION', 0, { ...result, fixtureInvocations: after.fixtureInvocations })
    }
    for (const forbiddenOp of ['B02b','D01','E01','E02','E03','F01']) {
      const result = await worker.request('run', { ...base, operation: forbiddenOp }) as Result
      assert.equal(result.code, 'INVALID_AUTHORIZATION')
    }
    const afterUnknown = await inspect(worker, valid)
    assert.equal(afterUnknown.fixtureInvocations, 0)
    evidence('unsupported future operation inventory', 'INVALID_AUTHORIZATION', 0,
      { code: 'INVALID_AUTHORIZATION', ok: false, fixtureInvocations: 0 })
    await expectDenial(worker, expired, 'A01', 'AUTHORIZATION_EXPIRED', 'expired authorization')
    const unapproved = authorization(1)
    await expectDenial(worker, unapproved, 'A01', 'APPROVAL_REQUIRED', 'well-formed manifest without selected approval')
    await expectDenial(worker, valid, 'B01', 'PREDECESSOR_REQUIRED', 'B01 requires A01 evidence')
    for (const { manifest, fixture } of wrongWire) {
      await expectDenial(worker, manifest, 'A01', 'OUTBOUND_SCOPE_REJECTED', fixture!)
      assert.equal((await inspect(worker, manifest)).evidence?.operations[0].state?.state, 'STOPPED')
    }
    assert.equal(await worker.queryUnboundRoute('/api/eval/conversations'), 404)
    assert.equal(await worker.queryUnboundRoute('/api/customer/v1/conversation'), 404)
    assert.equal(await worker.queryUnboundRoute('/__runtime/customer-bootstrap'), 404)
    assert.equal(await worker.queryUnboundRoute('/api/operator/resolve'), 404)
    assert.equal(await worker.queryUnboundRoute('/api/health'), 404)
    evidence('isolated Worker denies application and operator routes', 'NO_APPLICATION_ROUTES', 0, { ok: true, code: 'NO_APPLICATION_ROUTES' })
    assert.equal((await run(worker, single)).ok, true)
    await expectDenial(worker, single, 'B01', 'OPERATION_NOT_APPROVED', 'B01 requires explicit approval', 1)
    const a01 = await run(worker, valid, 'A01')
    assert.equal(a01.ok, true)
    assert.equal(a01.fixtureInvocations, 1)
    assert.equal(a01.evidence?.starts[0]?.status, 200)
    assert.ok(a01.evidence?.starts[0]?.invokedAt)
    evidence('first approved native request', 'ACCEPTED', 0, a01)
    const b01 = await run(worker, valid, 'B01')
    assert.equal(b01.ok, true)
    assert.equal(b01.fixtureInvocations, 2)
    assert.equal(b01.evidence?.starts.length, 2)
    const c01 = await run(worker, valid, 'C01')
    assert.equal(c01.ok, true)
    assert.equal(c01.fixtureInvocations, 2)
    assert.equal(c01.evidence?.operations.at(-1)?.state?.state, 'SUCCEEDED')
    assert.equal(c01.evidence?.starts.length, 2)
    evidence('A01 then B01 then local-only C01', 'ACCEPTED', 2, c01)
  } finally { await worker.stop() }

  const deniedMode = authorization(1)
  worker = await start(join(directory, 'interceptor-absent'), [{manifest: deniedMode}], false)
  try {
    await expectDenial(worker, deniedMode, 'A01', 'INTERCEPT_REQUIRED', 'missing interceptor fails closed')
  } finally { await worker.stop() }

  const entries = [
    ['retry-503', 3], ['timeout', 3], ['connection-failure', 2], ['malformed', 1], ['lost-response', 2],
    ['interrupt', 1], ['evidence-failure', 1], ['caller-abort', 2], ['redirect', 2], ['expired-rate', 1],
    ['expire-during-retry', 3], ['foreign-response', 1], ['ineligible', 1], ['forbidden', 1],
    ['late-after-consumption', 1], ['late-429-after-timeout', 3],
  ].map(([fixture, cap]) => ({ manifest: authorization(1, cap as 1 | 2 | 3), fixture: fixture as string }))
  const total = authorization(3, 1, 1)
  const concurrent = authorization(1, 1)
  const restart = authorization(3, 2)
  const increased = manifestSchema.parse({ ...restart, maxTotalStarts: 5, operations: restart.operations.map((op) =>
    op.id === 'A01' ? { ...op, maxStarts: 3 } : op) })
  const changed = manifestSchema.parse({ ...restart, expiresAt: restart.expiresAt + 1000 })
  const capped = authorization(3)
  const all = [...entries, {manifest: total}, {manifest: concurrent}, {manifest: restart}, {manifest: increased}, {manifest: changed}]
  const b = join(directory, 'accounting')
  worker = await start(b, all)
  try {
    const expected = [
      ['TRANSIENT_NETWORK_FAILURE',3,3],['TIMEOUT',1,1],['TRANSPORT_UNAVAILABLE',1,1],
      ['INVALID_RESPONSE',1,1],['TRANSPORT_UNAVAILABLE',1,1],['INTERRUPTED_BEFORE_INTERCEPT',1,0],
      ['EVIDENCE_UNAVAILABLE',0,0],['ABORTED',1,1],['INVALID_RESPONSE',1,1],['RATE_RESERVATION_REJECTED',0,0],
      ['AUTHORIZATION_EXPIRED',1,1],['INVALID_RESPONSE',1,1],['SHIPMENT_NOT_ELIGIBLE',1,1],['AUTHENTICATION_FAILED',1,1],
      ['RATE_RESERVATION_REJECTED',1,0],['TIMEOUT',1,1],
    ] as const
    for (let i = 0; i < entries.length; i++) {
      const { manifest, fixture } = entries[i]
      const [code, consumed, invocations] = expected[i]
      const result = await run(worker, manifest)
      assert.equal(result.code, code, fixture)
      assert.equal(result.evidence?.starts.length, consumed, fixture)
      assert.equal(result.fixtureInvocations, invocations, fixture)
      if (invocations) assert.equal(result.evidence?.starts.filter(({ invokedAt }) => invokedAt !== null).length, invocations)
      if (fixture === 'timeout' || fixture === 'late-429-after-timeout') {
        assert.equal(result.evidence?.starts[0].error, 'TIMEOUT')
        assert.equal(result.evidence?.starts[0].status, null)
      }
      evidence(fixture!, code, 0, result)
    }
    await expectDenial(worker, entries[0].manifest, 'A01', 'OPERATION_ALREADY_STARTED', 'fourth start against cap three', 3)
    assert.equal((await run(worker, total)).ok, true)
    await expectDenial(worker, total, 'B01', 'BUDGET_EXHAUSTED', 'total exhausted before B01', 1)
    const raced = await Promise.all(Array.from({ length: 12 }, () => run(worker, concurrent)))
    assert.equal(raced.filter(({ ok }) => ok).length, 1)
    assert.equal(raced.filter(({ code }) => ['ALREADY_COMPLETE','OPERATION_ALREADY_STARTED'].includes(code ?? '')).length, 11)
    const after = await inspect(worker, concurrent)
    assert.equal(after.fixtureInvocations, 1)
    assert.equal(after.evidence?.starts.length, 1)
    evidence('12 concurrent calls share exactly one remaining start', 'ONE_ADMITTED', 0, { ...after, code: 'ONE_ADMITTED' })

    assert.equal((await run(worker, restart)).ok, true)
    await expectDenial(worker, increased, 'A01', 'MANIFEST_CHANGED', 'increased cap under same identity', 0)
    await expectDenial(worker, changed, 'A01', 'MANIFEST_CHANGED', 'changed expiry under same identity', 0)
    assert.equal((await inspect(worker, restart)).evidence?.starts.length, 1)
  } finally { await worker.stop() }

  worker = await start(b, all)
  try {
    const seen = await inspect(worker, restart)
    assert.equal(seen.evidence?.starts.length, 1)
    assert.equal(seen.fixtureInvocations, 1)
    evidence('Worker restart retains consumed allowance', 'PERSISTED', 1, { ...seen, code: 'PERSISTED' }, 'same stable SQLite directory after Worker restart')
    await expectDenial(worker, restart, 'A01', 'ALREADY_COMPLETE', 'same manifest replay retains allowance', 1)
    const next = await run(worker, restart, 'B01')
    assert.equal(next.ok, true)
    assert.equal(next.fixtureInvocations, 2)
    evidence('approved B01 resumes after restart', 'ACCEPTED', 1, next, 'same stable SQLite directory after Worker restart')
    const retained = await inspect(worker, entries[5].manifest)
    assert.equal(retained.evidence?.starts.length, 1)
    assert.equal(retained.fixtureInvocations, 0)
    assert.equal(retained.evidence?.starts[0].invokedAt, null)
    evidence('interruption retains consumed allowance with no invocation', 'PERSISTED', 1, { ...retained, code: 'PERSISTED' })
  } finally { await worker.stop() }

  const rate = authorization(), blocked = authorization(), cooldown = authorization(), rateRetry = authorization()
  const unauthorized = authorization(), conflicting = authorization()
  const crash = authorization(1, 1)
  const c = join(directory, 'rate-and-restart')
  const more = [{manifest: rate},{manifest: blocked},{manifest: cooldown,fixture:'cooldown'},{manifest: rateRetry,fixture:'retry-429'},
    {manifest: unauthorized,fixture:'auth-failure'},{manifest: conflicting,fixture:'conflicting-ndr'},{manifest: crash,fixture:'crash'},
    {manifest: capped,fixture:'third-attempt'}]
  worker = await start(c, more)
  try {
    const retry = await run(worker, rateRetry)
    assert.equal(retry.ok, true)
    assert.equal(retry.fixtureInvocations, 2)
    assert.deepEqual(retry.evidence?.starts.map(({ status }) => status), [429,200])
    assert.ok(retry.evidence!.starts[1].consumedAt - retry.evidence!.starts[0].consumedAt >= 1000)
    evidence('429 Retry-After and fresh reservation', 'ACCEPTED', 0, retry)
    const thirdA = await run(worker, capped)
    assert.equal(thirdA.ok, true)
    assert.equal(thirdA.fixtureInvocations, 3)
    const thirdB = await run(worker, capped, 'B01')
    assert.equal(thirdB.ok, true)
    assert.equal(thirdB.fixtureInvocations, 6)
    assert.equal(thirdB.evidence?.operations[0]?.limits.remainingTotal, 0)
    assert.deepEqual(thirdB.evidence?.starts.map(({ status }) => status), [503,503,200,503,503,200])
    const result = await run(worker, capped, 'C01')
    assert.equal(result.ok, true)
    assert.equal(result.fixtureInvocations, 6)
    evidence('maximum six including four retries and zero C01 starts', 'ACCEPTED', 0, result)
    const unauthorizedRead = await run(worker, unauthorized)
    assert.equal(unauthorizedRead.code, 'AUTHENTICATION_FAILED')
    assert.equal(unauthorizedRead.fixtureInvocations, 1)
    await expectDenial(worker, unauthorized, 'B01', 'PREDECESSOR_REQUIRED', 'failed A01 blocks B01', 1)
    assert.equal((await run(worker, conflicting)).ok, true)
    const conflict = await run(worker, conflicting, 'B01')
    assert.equal(conflict.code, 'NDR_EVIDENCE_CONFLICT')
    assert.equal(conflict.fixtureInvocations, 2)
    await expectDenial(worker, conflicting, 'C01', 'PREDECESSOR_REQUIRED', 'conflicting NDR prevents normalization', 2)
    const unresolved = run(worker, crash).catch(() => undefined)
    let inFlight: Result | undefined
    for (let i = 0; i < 45; i++) {
      inFlight = await inspect(worker, crash)
      if (inFlight.fixtureInvocations) break
      await delay(20)
    }
    assert.equal(inFlight?.fixtureInvocations, 1)
    assert.ok(inFlight.evidence?.starts[0]?.invokedAt)
    await worker.stop(true)
    await unresolved
  } finally { await worker.stop() }

  worker = await start(c, more)
  try {
    const retained = await inspect(worker, crash)
    assert.equal(retained.evidence?.starts.length, 1)
    assert.equal(retained.fixtureInvocations, 1)
    assert.equal(retained.evidence?.starts[0]?.status, null)
    await expectDenial(worker, crash, 'A01', 'OPERATION_ALREADY_STARTED', 'abrupt restart cannot replay unresolved operation', 1)
    const held = await run(worker, cooldown)
    assert.equal(held.code, 'DEFERRED')
    assert.equal(held.fixtureInvocations, 1)
    assert.equal(held.evidence?.starts[0].status, 429)
    await expectDenial(worker, rate, 'A01', 'DEFERRED', 'distinct authorization shares credential cooldown')
  } finally { await worker.stop() }
  worker = await start(c, more)
  try {
    await expectDenial(worker, blocked, 'A01', 'DEFERRED', 'credential cooldown persists across restart')
  } finally { await worker.stop() }

  const interruptedDirectory = join(directory, 'startup-interruption')
  const controller = new AbortController()
  const startup = startSyntheticVerification(interruptedDirectory, [await manifestDigest(valid)], {}, true, controller.signal)
  const failedStartup = assert.rejects(startup, /startup cancelled/u)
  let workerPid: number | undefined
  for (let i = 0; i < 100 && !workerPid; i++) {
    try { workerPid = JSON.parse(await readFile(join(interruptedDirectory, 'runner.lock'), 'utf8')).workerPid as number }
    catch { await delay(5) }
  }
  controller.abort()
  await failedStartup
  assert.ok(workerPid)
  assert.throws(() => process.kill(workerPid!, 0), { code: 'ESRCH' })
  assert.throws(() => process.kill(-workerPid!, 0), { code: 'ESRCH' })
  await assert.rejects(access(join(interruptedDirectory, 'runner.lock')), { code: 'ENOENT' })
  evidence('cancel startup after Wrangler spawn', 'WORKER_AND_LOCK_CLEARED', 0, { ok: true, code: 'WORKER_AND_LOCK_CLEARED' })
  return results
}
