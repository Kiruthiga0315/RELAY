import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { access, chmod, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'
import { readLiveActivation } from '../../scripts/native-approval.ts'
import { startLiveActivationFixture, startSyntheticVerification } from '../../scripts/native-verification.ts'
import { liveManifestSchema, manifestDigest, sha256, type LiveApproval, type LiveManifest } from '../../verification/manifest.ts'
import type { publicNdrEvidence, publicShipmentEvidence } from '../../verification/evidence.ts'

const credential = 'test-only-native-activation-fixture'
type Worker = Awaited<ReturnType<typeof startLiveActivationFixture>>
type Result = {
  ok: boolean; code?: string; fixtureInvocations?: number
  evidence?: {
    starts: { op: string; ordinal: number; invokedAt: number | null; status: number | null; outcome: string }[]
    operations: { operation: string; state: { state: string; code: string | null } | null;
      limits: { total: number; remainingTotal: number; remainingOp: number } }[]
    observations?: { A01: unknown; B01: unknown }
    projection?: { A01: ReturnType<typeof publicShipmentEvidence> | null; B01: ReturnType<typeof publicNdrEvidence> | null }
  }
}

async function scope(total = 6, expiresIn = 600_000, perStep = 3): Promise<LiveManifest> {
  const awb = 'fixture-activation-shipment'
  const now = Date.now()
  return liveManifestSchema.parse({
    version: 1, mode: 'live', authorizationId: randomUUID(), issuedAt: now - 1000, expiresAt: now + expiresIn,
    credentialRef: 'test-only-key-reference', credentialSha256: await sha256(credential), awb,
    operations: [
      { id: 'A01', method: 'GET', path: '/v1/shipments/' + awb, query: {}, body: null, maxStarts: perStep, requires: [] },
      { id: 'B01', method: 'GET', path: '/v1/ndr',
        query: { status: 'open', page: 1, per_page: 50, awb }, body: null, maxStarts: perStep, requires: ['A01'] },
      { id: 'C01', method: 'LOCAL', path: null, query: {}, body: null, maxStarts: 0, requires: ['A01', 'B01'] },
    ],
    maxTotalStarts: total, attemptTimeoutMs: 2000, operationTimeoutMs: 6000, ratePolicy: 'relay-default-27-per-minute',
  })
}

async function fixtureApproval(manifest: LiveManifest): Promise<LiveApproval> {
  return { decision: 'APPROVE_PHASE_02F2B_READ_ONLY', authorizationId: manifest.authorizationId,
    digest: await manifestDigest(manifest), approvedAt: manifest.issuedAt, exclusiveCredentialUse: true }
}

const body = (manifest: LiveManifest, operation = 'A01') =>
  ({ mode: 'live', credentialRef: manifest.credentialRef, manifest, operation })
const run = (worker: Worker, manifest: LiveManifest, operation = 'A01') =>
  worker.request('run', body(manifest, operation)) as Promise<Result>
const inspect = (worker: Worker, manifest: LiveManifest) =>
  worker.request('status', body(manifest)) as Promise<Result>

async function fixtureLedger(directory: string, readOnly: boolean) {
  const state = join(directory, 'state')
  for (const file of (await readdir(state, { recursive: true })).filter((name) => name.endsWith('.sqlite'))) {
    const database = new DatabaseSync(join(state, file), { readOnly })
    if (database.prepare("SELECT 1 FROM sqlite_schema WHERE name='verification_steps'").get()) return database
    database.close()
  }
  throw new Error('The synthetic verification ledger was not found')
}

export async function verifyNativeActivation(directory: string) {
  directory = join(await realpath(dirname(directory)), basename(directory))
  const evidence: Record<string, unknown>[] = []
  function verify(name: string, result: Result, code: string, consumed: number, invoked: number, newlyInvoked = invoked) {
    assert.equal(result.code ?? (result.ok ? 'ACCEPTED' : 'DENIED'), code, name)
    assert.equal(result.evidence?.starts.length ?? 0, consumed, name)
    assert.equal(result.evidence?.starts.filter((start) => start.invokedAt !== null).length ?? 0, invoked, name)
    assert.equal(result.fixtureInvocations ?? 0, invoked, name)
    evidence.push({ name, decision: code, consumed, recordedInvocations: invoked, newlyInterceptedFetches: newlyInvoked,
      operations: result.evidence?.operations ?? [], attempts: result.evidence?.starts ?? [],
      observations: result.evidence?.observations ?? null, verdict: 'PASS' })
  }
  const valid = await scope()
  const receipt = await fixtureApproval(valid)
  const privateRoot = join(directory, 'owner-fixture')
  await mkdir(join(privateRoot, 'state'), { mode: 0o700, recursive: true })
  await chmod(privateRoot, 0o700)
  const save = (name: string, data: unknown) => writeFile(join(privateRoot, name), JSON.stringify(data), { mode: 0o600 })
  await save('manifest.local.json', valid)
  await save('credential.local.json', { reference: valid.credentialRef, credential })
  await assert.rejects(readLiveActivation(privateRoot, false), { code: 'ENOENT' })
  const receiptName = `approval-${valid.authorizationId}.json`
  await save(receiptName, { ...receipt, digest: '0'.repeat(64) })
  await assert.rejects(readLiveActivation(privateRoot, false), /requires a current owner approval/u)
  await save(receiptName, receipt)
  assert.equal((await readLiveActivation(privateRoot, false)).digest, receipt.digest)
  await chmod(join(privateRoot, 'credential.local.json'), 0o644)
  await assert.rejects(readLiveActivation(privateRoot, false), /owner-only private JSON/u)
  await chmod(join(privateRoot, 'credential.local.json'), 0o600)
  await save('credential.local.json', { reference: valid.credentialRef, credential: 'different-fixture-key' })
  await assert.rejects(readLiveActivation(privateRoot, false), /does not match the reviewed scope/u)
  const noninteractive = spawnSync(process.execPath, ['scripts/native-verification.ts', '--approve-live'],
    { input: 'APPROVE ' + receipt.digest + '\n', encoding: 'utf8' })
  assert.equal(noninteractive.status, 1)
  assert.match(noninteractive.stderr, /approval requires an interactive terminal/u)
  verify('private launcher preflight and terminal-only owner ceremony', { ok: true }, 'ACCEPTED', 0, 0)

  let worker = await startLiveActivationFixture(join(directory, 'no-owner-receipt'), undefined, credential)
  try {
    verify('live mode and valid manifest without an explicit owner receipt', await run(worker, valid), 'APPROVAL_REQUIRED', 0, 0)
  } finally { await worker.stop() }

  const expired = await scope(6, -1)
  const activationDenials = [
    { name: 'expired approval', manifest: expired, approval: await fixtureApproval(expired), credential, interception: true, code: 'AUTHORIZATION_EXPIRED' },
    { name: 'wrong selected credential', manifest: valid, approval: receipt, credential: 'wrong-fixture-key', interception: true, code: 'CREDENTIAL_MISMATCH' },
    { name: 'missing live test boundary fails closed', manifest: valid, approval: receipt, credential, interception: false, code: 'INTERCEPT_REQUIRED' },
  ]
  for (const [index, test] of activationDenials.entries()) {
    worker = await startLiveActivationFixture(join(directory, 'activation-denial-' + index), test.approval, test.credential, '', test.interception)
    try { verify(test.name, await run(worker, test.manifest), test.code, 0, 0) }
    finally { await worker.stop() }
  }

  const stable = join(directory, 'approved')
  worker = await startLiveActivationFixture(stable, receipt, credential, 'third-attempt')
  try {
    const changed = { ...valid, maxTotalStarts: 5 }
    verify('changed scope does not match approved digest', await run(worker, changed), 'APPROVAL_REQUIRED', 0, 0)
    verify('unsupported operation', await run(worker, valid, 'E01'), 'INVALID_AUTHORIZATION', 0, 0)
    verify('B01 requires conclusive A01 before reservation', await run(worker, valid, 'B01'), 'PREDECESSOR_REQUIRED', 0, 0)
    assert.equal(await worker.queryUnboundRoute('/api/health'), 404)
    assert.equal(await worker.queryUnboundRoute('/api/eval/conversations'), 404)
    assert.equal(await worker.queryUnboundRoute('/api/customer/v1/conversation'), 404)
    assert.equal(await worker.queryUnboundRoute('/api/operator/resolve'), 404)
    for (const diagnostic of ['/json/list', '/cdn-cgi/local/explorer', '/cdn-cgi/local/explorer/api', '/cdn-cgi/local/observability']) {
      assert.equal(await worker.queryUnboundRoute(diagnostic, true), 404)
    }
    verify('isolated live Worker denies application and runtime diagnostic routes', { ok: true }, 'ACCEPTED', 0, 0)
    const simultaneous = await Promise.all(Array.from({ length: 12 }, () => run(worker, valid)))
    const completed = simultaneous.find((result) => result.ok)
    assert.ok(completed)
    assert.equal(simultaneous.filter(({ ok }) => ok).length, 1)
    assert.ok(simultaneous.every(({ ok, code }) => ok || code === 'OPERATION_ALREADY_STARTED' || code === 'ALREADY_COMPLETE'))
    assert.deepEqual(completed.evidence?.starts.map(({ status }) => status), [503, 503, 200])
    assert.equal(completed.evidence?.operations[0].limits.remainingOp, 0)
    verify('exact A01 with two retries under twelve concurrent calls', completed, 'ACCEPTED', 3, 3)
    const fourth = await run(worker, valid)
    assert.equal(fourth.code, 'ALREADY_COMPLETE')
    verify('fourth A01 start blocked', { ...await inspect(worker, valid), code: fourth.code }, 'ALREADY_COMPLETE', 3, 3, 0)
  } finally { await worker.stop() }

  worker = await startLiveActivationFixture(stable, receipt, credential, 'third-attempt')
  try {
    const retained = await inspect(worker, valid)
    assert.deepEqual(retained.evidence?.observations?.A01, {
      status: 'NDR', shipmentMatches: true, optedOut: false, paymentMode: null, nextAttemptPresent: false, timelineCount: 0,
    })
    verify('restart retains three live-mode charges and normalized evidence', retained, 'ACCEPTED', 3, 3, 0)
    const second = await run(worker, valid, 'B01')
    assert.deepEqual(second.evidence?.starts.map(({ op, status }) => [op, status]).slice(3),
      [['B01', 503], ['B01', 503], ['B01', 200]])
    assert.equal(second.evidence?.operations[1].limits.remainingTotal, 0)
    assert.deepEqual(second.evidence?.observations?.B01, {
      records: 1, matchingShipment: 1, duplicateEventIds: 0, continuation: false, reasonCodePresent: false,
    })
    verify('exact filtered B01 with two retries and six total', second, 'ACCEPTED', 6, 6, 3)
    const seventh = await run(worker, valid, 'B01')
    assert.equal(seventh.code, 'ALREADY_COMPLETE')
    verify('seventh start blocked after six charges', { ...await inspect(worker, valid), code: seventh.code }, 'ALREADY_COMPLETE', 6, 6, 0)
    verify('C01 remains local with exhausted provider allowance', await run(worker, valid, 'C01'), 'ACCEPTED', 6, 6, 0)
  } finally { await worker.stop() }
  const changed = { ...valid, expiresAt: valid.expiresAt + 1000 }
  worker = await startLiveActivationFixture(stable, await fixtureApproval(changed), credential)
  try {
    verify('durable identity rejects a new receipt for a changed manifest', await run(worker, changed), 'MANIFEST_CHANGED', 0, 0)
  } finally { await worker.stop() }

  const lowBudget = await scope(2)
  worker = await startLiveActivationFixture(join(directory, 'total-cap'), await fixtureApproval(lowBudget), credential, 'third-attempt')
  try {
    const stopped = await run(worker, lowBudget)
    assert.equal(stopped.evidence?.operations[0].limits.remainingTotal, 0)
    assert.equal(stopped.evidence?.operations[0].limits.remainingOp, 1)
    verify('independent total cap blocks retry before operation cap', stopped, 'BUDGET_EXHAUSTED', 2, 2)
  } finally { await worker.stop() }

  const lowOperationCap = await scope(4, 600_000, 2)
  worker = await startLiveActivationFixture(join(directory, 'operation-cap'), await fixtureApproval(lowOperationCap), credential, 'third-attempt')
  try {
    const stopped = await run(worker, lowOperationCap)
    assert.equal(stopped.evidence?.operations[0].limits.remainingTotal, 2)
    assert.equal(stopped.evidence?.operations[0].limits.remainingOp, 0)
    verify('operation cap stops retry with total capacity remaining', stopped, 'BUDGET_EXHAUSTED', 2, 2)
  } finally { await worker.stop() }

  const unfiltered = await scope()
  worker = await startLiveActivationFixture(join(directory, 'required-b01-filter'), await fixtureApproval(unfiltered),
    credential, 'wrong-b01-query')
  try {
    assert.equal((await run(worker, unfiltered)).ok, true)
    const rejected = await run(worker, unfiltered, 'B01')
    assert.deepEqual(rejected.evidence?.starts.map(({ op }) => op), ['A01'])
    verify('B01 without the approved shipment filter', rejected, 'OUTBOUND_SCOPE_REJECTED', 1, 1, 0)
  } finally { await worker.stop() }

  const faults = [
    ['wrong-shipment', 'OUTBOUND_SCOPE_REJECTED', 0], ['wrong-origin', 'OUTBOUND_SCOPE_REJECTED', 0],
    ['unexpected-query', 'OUTBOUND_SCOPE_REJECTED', 0], ['unauthorized-post', 'OUTBOUND_SCOPE_REJECTED', 0],
    ['wrong-credential', 'OUTBOUND_SCOPE_REJECTED', 0], ['redirect', 'INVALID_RESPONSE', 1],
    ['timeout', 'TIMEOUT', 1], ['caller-abort', 'ABORTED', 1], ['evidence-failure', 'EVIDENCE_UNAVAILABLE', 0],
    ['late-429-after-timeout', 'TIMEOUT', 1], ['sync-failure', 'EVIDENCE_UNAVAILABLE', 1, 0],
  ] as const
  for (const [fixture, code, starts, invocations = starts] of faults) {
    const manifest = await scope()
    worker = await startLiveActivationFixture(join(directory, fixture), await fixtureApproval(manifest), credential, fixture)
    try {
      const result = await run(worker, manifest)
      verify(fixture, result, code, starts, invocations)
      if (fixture === 'timeout' || fixture === 'late-429-after-timeout') assert.equal(result.evidence?.starts[0].status, null)
      if (fixture === 'evidence-failure' || fixture === 'sync-failure') {
        assert.equal((await run(worker, manifest)).code, 'OPERATION_ALREADY_STARTED')
        assert.equal((await run(worker, manifest, 'B01')).code, 'PREDECESSOR_REQUIRED')
        assert.equal((await inspect(worker, manifest)).fixtureInvocations, 0)
      }
    } finally { await worker.stop() }
  }

  const cancel = await scope()
  const cancelReceipt = await fixtureApproval(cancel)
  const cancelDirectory = join(directory, 'launcher-abort')
  worker = await startLiveActivationFixture(cancelDirectory, cancelReceipt, credential, 'retry-backoff')
  try {
    const lock = join(cancelDirectory, 'runner.lock')
    const { workerPid } = JSON.parse(await readFile(lock, 'utf8')) as { workerPid: number }
    const controller = new AbortController()
    const pending = assert.rejects(worker.request('run', body(cancel), controller.signal), { name: 'AbortError' })
    let seen: Result | undefined
    for (let attempt = 0; attempt < 35; attempt++) {
      seen = await inspect(worker, cancel)
      if (seen.evidence?.starts[0]?.status === 503) break
      await delay(10)
    }
    assert.equal(seen?.evidence?.starts[0]?.status, 503)
    controller.abort()
    await pending
    assert.throws(() => process.kill(-workerPid, 0), { code: 'ESRCH' })
    await assert.rejects(access(lock), { code: 'ENOENT' })
  } finally { await worker.stop() }
  worker = await startLiveActivationFixture(cancelDirectory, cancelReceipt, credential)
  try {
    const retained = await inspect(worker, cancel)
    assert.equal(retained.evidence?.operations[0].state?.state, 'RUNNING')
    assert.equal((await run(worker, cancel)).code, 'OPERATION_ALREADY_STARTED')
    assert.equal((await run(worker, cancel, 'B01')).code, 'PREDECESSOR_REQUIRED')
    verify('launcher cancellation during retry backoff retained one charge and stopped the process group', retained, 'ACCEPTED', 1, 1)
  } finally { await worker.stop() }

  worker = await startSyntheticVerification(join(directory, 'synthetic-isolation'), [receipt.digest], {}, false)
  try {
    verify('synthetic Worker rejects live manifest despite matching digest', await run(worker, valid), 'INVALID_AUTHORIZATION', 0, 0)
  } finally { await worker.stop() }

  const projectedScope = await scope()
  const projectedReceipt = await fixtureApproval(projectedScope)
  const projectionDirectory = join(directory, 'bounded-evidence')
  worker = await startLiveActivationFixture(projectionDirectory, projectedReceipt, credential, 'bounded-evidence')
  try {
    assert.equal((await run(worker, projectedScope)).ok, true)
    assert.equal((await run(worker, projectedScope, 'B01')).ok, true)
    const comparison = await run(worker, projectedScope, 'C01')
    assert.equal(comparison.ok, true)
    assert.equal(comparison.fixtureInvocations, 2)
  } finally { await worker.stop() }

  // Read only the verification fixture's versioned records. The production
  // status route has no entry point for exact private projection values.
  const projectedDatabase = await fixtureLedger(projectionDirectory, true)
  try {
    const retain = projectedDatabase.prepare(`SELECT
      CASE WHEN key LIKE '%:A01' THEN 1 ELSE 0 END AS shipment,
      instr(value, CAST(? AS BLOB)) > 0 AS date,
      instr(value, CAST(? AS BLOB)) > 0 AS timestamp,
      instr(value, CAST(? AS BLOB)) > 0 AS reason,
      instr(value, CAST(? AS BLOB)) > 0 AS rawFixtureMarker
      FROM _cf_KV WHERE key LIKE 'live-projection-v1:%'
      ORDER BY shipment DESC`)
    const retained = retain.all('2026-12-24', '2026-12-23T14:25:00.000Z', 'CUSTOMER_NOT_REACHABLE', 'private-fixture-')
    assert.deepEqual(retained.map((row) => Object.values(row)), [[1,1,1,0,0], [0,0,0,1,0]])
  } finally { projectedDatabase.close() }

  worker = await startLiveActivationFixture(projectionDirectory, projectedReceipt, credential)
  try {
    const retained = await inspect(worker, projectedScope)
    const projection = retained.evidence?.projection
    assert.equal(projection?.A01?.appointmentState, 'validated')
    assert.deepEqual(projection.A01.timeline.entries, [
      { event: { state: 'retained', type: 'string' }, at: { state: 'retained', type: 'string' } },
      { event: { state: 'retained', type: 'string' }, at: { state: 'missing' } },
    ])
    assert.equal(projection.B01?.reasonState, 'retained')
    assert.equal(projection.B01.publicReasonClassification, null)
    for (const marker of [projectedScope.awb, credential, '2026-12-24', '2026-12-23T14:25:00.000Z',
      'CUSTOMER_NOT_REACHABLE', 'private-fixture-']) assert.ok(!JSON.stringify(retained).includes(marker))
    verify('bounded private projection persists with redacted readback after restart', retained, 'ACCEPTED', 2, 2, 2)
  } finally { await worker.stop() }

  const historicalDatabase = await fixtureLedger(projectionDirectory, false)
  try {
    // Restore the disposable store to the Phase 02F.2b record shape.
    assert.equal(historicalDatabase.prepare("DELETE FROM _cf_KV WHERE key LIKE 'live-projection-v1:%'").run().changes, 2)
  } finally { historicalDatabase.close() }
  worker = await startLiveActivationFixture(projectionDirectory, projectedReceipt, credential)
  try {
    const legacy = await inspect(worker, projectedScope)
    assert.equal(legacy.evidence?.projection, undefined)
    assert.deepEqual(legacy.evidence?.observations, {
      A01: { status: 'NDR', shipmentMatches: true, optedOut: false, paymentMode: 'cod', nextAttemptPresent: true, timelineCount: 2 },
      B01: { records: 1, matchingShipment: 1, duplicateEventIds: 0, continuation: false, reasonCodePresent: true },
    })
    assert.equal((await run(worker, projectedScope)).code, 'ALREADY_COMPLETE')
    verify('legacy-only records remain readable without projection backfill or replay', legacy, 'ACCEPTED', 2, 2, 0)
  } finally { await worker.stop() }

  const invalidReason = await scope()
  worker = await startLiveActivationFixture(join(directory, 'invalid-reason-evidence'),
    await fixtureApproval(invalidReason), credential, 'invalid-reason-evidence')
  try {
    assert.equal((await run(worker, invalidReason)).ok, true)
    const denied = await run(worker, invalidReason, 'B01')
    assert.equal(denied.evidence?.projection?.B01, null)
    assert.equal((await run(worker, invalidReason, 'C01')).code, 'PREDECESSOR_REQUIRED')
    verify('typed NDR parser rejects unexpected reason type before projection', denied, 'INVALID_RESPONSE', 2, 2, 2)
  } finally { await worker.stop() }

  const missingIdentity = await scope()
  worker = await startLiveActivationFixture(join(directory, 'missing-shipment-identity'),
    await fixtureApproval(missingIdentity), credential, 'missing-shipment-identity')
  try {
    const denied = await run(worker, missingIdentity)
    assert.deepEqual(denied.evidence?.observations, { A01: null, B01: null })
    assert.equal(denied.evidence?.projection, undefined)
    assert.equal((await run(worker, missingIdentity, 'B01')).code, 'PREDECESSOR_REQUIRED')
    verify('missing shipment echo produces no shipment evidence and blocks B01', denied, 'SHIPMENT_NOT_ELIGIBLE', 1, 1)
  } finally { await worker.stop() }

  const ambiguousNdr = await scope()
  worker = await startLiveActivationFixture(join(directory, 'ambiguous-ndr-evidence'),
    await fixtureApproval(ambiguousNdr), credential, 'ambiguous-ndr-evidence')
  try {
    assert.equal((await run(worker, ambiguousNdr)).ok, true)
    const denied = await run(worker, ambiguousNdr, 'B01')
    assert.equal(denied.evidence?.projection?.B01?.reasonState, 'withheld')
    assert.equal(denied.evidence?.projection?.B01?.conflictingEventIds, 1)
    assert.deepEqual(denied.evidence?.observations?.B01, {
      records: 2, matchingShipment: 1, duplicateEventIds: 1, continuation: false, reasonCodePresent: false,
    })
    assert.equal((await run(worker, ambiguousNdr, 'C01')).code, 'PREDECESSOR_REQUIRED')
    verify('ambiguous NDR with conflicting repeat withholds reason and blocks C01', denied, 'NDR_EVIDENCE_CONFLICT', 2, 2)
  } finally { await worker.stop() }

  const failedWrite = await scope()
  const failureReceipt = await fixtureApproval(failedWrite)
  const failureDirectory = join(directory, 'projection-write-failure')
  worker = await startLiveActivationFixture(failureDirectory, failureReceipt, credential, 'projection-write-failure')
  try {
    assert.equal((await run(worker, failedWrite)).ok, true)
    const failed = await run(worker, failedWrite, 'B01')
    assert.equal(failed.code, 'EVIDENCE_UNAVAILABLE')
    const retained = await inspect(worker, failedWrite)
    assert.equal(retained.evidence?.operations[1].state?.state, 'RUNNING')
    assert.equal(retained.evidence?.observations?.B01, null)
    assert.equal(retained.evidence?.projection?.B01, null)
    assert.equal((await run(worker, failedWrite, 'B01')).code, 'OPERATION_ALREADY_STARTED')
    assert.equal((await run(worker, failedWrite, 'C01')).code, 'PREDECESSOR_REQUIRED')
    verify('projection write failure rolls back terminal state and preserves consumed start',
      { ...retained, code: failed.code }, 'EVIDENCE_UNAVAILABLE', 2, 2, 2)
  } finally { await worker.stop() }
  return evidence
}
