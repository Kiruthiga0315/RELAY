import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { verifySandboxProbe } from './sandbox-test.ts'
import { evaluatorDisabled, resumeEvaluator, verifyEvaluator } from './evaluator.ts'
import { customerHttp, resumeCustomer, setupCustomer, verifyCustomer } from './customer.ts'
import { openCustomerBrowser, verifyCustomerBrowser } from './customer-browser.ts'
import { verifySharedRecovery } from './integration.ts'
import { resumeContactSuppression, verifyContactSuppression } from './contact-suppression.ts'
import { verifyNativeRunner } from './native-verification.ts'
import { verifySyntheticWrite } from './synthetic-write.ts'
import { verifyNativeActivation } from './native-activation.ts'

const repo = resolve(import.meta.dirname, '../..')
const root = await mkdtemp(join(tmpdir(), 'relay-runtime-'))
const health = { status: 'ok', service: 'relay', phase: '01A' }
const rawMarkers = [
  'synthetic-relay-runtime-credential-alpha',
  'synthetic-relay-runtime-credential-beta',
  'synthetic-relay-runtime-rate-alpha',
  'synthetic-relay-runtime-rate-beta',
  'synthetic-relay-runtime-rate-gamma',
  'synthetic-relay-runtime-rate-clock',
  'synthetic-relay-runtime-command-key',
  'synthetic-relay-runtime-policy-key',
  'synthetic-relay-runtime-extra-key',
  'synthetic-relay-runtime-fence-key',
  'synthetic-relay-runtime-conversation-key',
  'SYNTHETIC-PRIVATE-ADDRESS',
]
const token = randomBytes(32).toString('hex')
const identityKey = randomBytes(32).toString('hex')
const encryptionKey = randomBytes(32).toString('hex')
const operatorKey = randomBytes(32).toString('hex')
const sensitiveValues = [...rawMarkers, token, identityKey, encryptionKey, operatorKey]
const logs: string[] = []

async function loopbackPort() {
  const server = createServer()
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolveListen)
  })
  const address = server.address()
  await new Promise<void>((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()))
  assert.ok(address && typeof address !== 'string')
  return address.port
}

async function start(directory: string, config: unknown, quiet = false) {
  await mkdir(directory, { recursive: true })
  const configPath = join(directory, 'wrangler.jsonc')
  await writeFile(configPath, JSON.stringify(config), { mode: 0o600 })
  const port = quiet ? await loopbackPort() : 0
  const child = spawn(process.execPath, [
    join(repo, 'node_modules/wrangler/bin/wrangler.js'),
    'dev', '--local', '--ip', '127.0.0.1', '--port', String(port),
    '--inspector-port', '0', '--persist-to', join(directory, 'state'), '--config', configPath,
    ...(quiet ? ['--log-level', 'warn'] : []),
  ], {
    cwd: directory,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      WRANGLER_SEND_METRICS: 'false',
      WRANGLER_LOG_PATH: join(directory, 'wrangler.log'),
      CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
    },
  })
  let output = ''
  child.stdout.on('data', (chunk) => { output += chunk.toString() })
  child.stderr.on('data', (chunk) => { output += chunk.toString() })
  const closed = new Promise<number | null>((resolveClose, reject) => {
    child.once('close', resolveClose)
    child.once('error', reject)
  })

  async function stop(abrupt = false) {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      process.kill(-child.pid, abrupt ? 'SIGKILL' : 'SIGINT')
      const clean = await Promise.race([closed.then(() => true), delay(4_000, false, { ref: false })])
      if (!clean) {
        process.kill(-child.pid, 'SIGKILL')
        await closed
        throw new Error('Wrangler did not stop cleanly')
      }
    }
    const code = await closed
    if (abrupt) {
      assert.equal(child.signalCode, 'SIGKILL')
      // An abrupt stop cannot clean Wrangler's compiled fixture bundles. The
      // generated bundles embed test constants; persisted state is separate.
      await rm(join(directory, '.wrangler', 'tmp'), { recursive: true, force: true })
    }
    logs.push(output)
    return code
  }

  try {
    const url = await poll(async () => {
      if (child.exitCode !== null) throw new Error('Wrangler exited before readiness')
      if (quiet) {
        const local = 'http://127.0.0.1:' + port
        try {
          const response = await fetch(local + '/api/health', { signal: AbortSignal.timeout(400) })
          if (response.ok) return local
        } catch { /* The listener is starting. */ }
        return
      }
      return output.match(/Ready on (http:\/\/127\.0\.0\.1:\d+)/)?.[1]
    }, 25_000, 'Wrangler readiness')
    return { url, output: () => output, stop }
  } catch (error) {
    await stop()
    const redacted = sensitiveValues.reduce((value, secret) => value.replaceAll(secret, '[redacted]'), output)
    throw new Error(redacted.trim(), { cause: error })
  }
}

async function poll<T>(check: () => Promise<T | undefined>, timeout: number, label: string) {
  const end = Date.now() + timeout
  do {
    const result = await check()
    if (result !== undefined) return result
    await delay(60)
  } while (Date.now() < end)
  throw new Error('Timed out: ' + label)
}

type Snapshot = {
  state: { workflow: string; contact: string; appointment: string; version: number }
  followUp: { contact: string }
  separate: { contact: string; version: number }
  inspection: {
    version: number
    jobs: { key: string; status: string; attempts: number }[]
    effects: number
    batchSizes: number[]
    nextAlarm: number | null
    conversations: number
    workflowEvents: number
  }
}

async function request<T>(base: string, path: string, authorized = true): Promise<T> {
  const response = await fetch(base + path, {
    method: 'POST',
    headers: authorized ? { Authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(25_000),
  })
  const body = await response.text()
  for (const value of sensitiveValues) assert.ok(!body.includes(value), 'Runtime response contains a credential')
  assert.equal(response.status, authorized ? 200 : 404, body)
  return (authorized ? JSON.parse(body) : undefined) as T
}

async function scanDirectory(directory: string) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name)
    if (entry.isDirectory()) await scanDirectory(file)
    if (!entry.isFile() || entry.name === '.dev.vars') continue
    const bytes = await readFile(file)
    for (const secret of sensitiveValues) {
      const isBrowser = directory.startsWith(join(repo, 'dist'))
      assert.ok(!bytes.includes(secret), `Credential marker found in ${isBrowser ? 'browser asset' : 'local runtime evidence'}: ${relative(root, file)}`)
    }
  }
}

async function runCustomer(directory: string, fixture: unknown, demo = false) {
  await mkdir(directory)
  await writeFile(join(directory, '.dev.vars'), [
    'RELAY_RUNTIME_TESTS=1', 'RELAY_RUNTIME_TOKEN=' + token,
    'TENANT_IDENTITY_KEY=' + identityKey, 'TENANT_ENCRYPTION_KEY=' + encryptionKey,
    'CUSTOMER_ENABLED=true', 'EVAL_ENABLED=' + String(!demo), '',
  ].join('\n'), { mode: 0o600 })
  const worker = await start(directory, fixture, true)
  let result: Awaited<ReturnType<typeof verifyCustomer>> | undefined
  let shared: Awaited<ReturnType<typeof verifySharedRecovery>> | undefined
  let contactSafety: Awaited<ReturnType<typeof verifyContactSuppression>> | undefined
  try {
    if (demo) {
      const name = process.argv[3] ?? 'schedule'
      assert.ok(['schedule', 'address', 'payment', 'refusal', 'observed-only', 'no-effect-uncertain', 'voice'].includes(name))
      const cookie = await setupCustomer(worker.url, token, 'demo-' + name, 660)
      const chrome = await openCustomerBrowser(root, true)
      try {
        await chrome.cookie(worker.url, cookie)
        await chrome.send('Page.navigate', { url: worker.url + '/' })
        console.log('Synthetic RELAY customer workspace opened in an isolated Chrome window. Press Ctrl+C to finish.')
        await Promise.race([chrome.exited, new Promise<void>((resolve) => process.once('SIGINT', () => resolve()))])
      } finally {
        await chrome.close()
      }
      return
    }
    if (!process.argv.includes('--browser-only')) {
      shared = await verifySharedRecovery(worker.url, token)
      console.log('SHARED_RECOVERY ' + JSON.stringify({ scenarios: shared.evidence, timing: shared.timing }))
      if (!process.argv.includes('--shared-only')) {
        contactSafety = await verifyContactSuppression(worker.url, token)
        result = await verifyCustomer(worker.url, token)
        console.log('CUSTOMER_HTTP ' + JSON.stringify(result.evidence))
      }
    }
    if (!result && process.env.RELAY_BROWSER_EVIDENCE) {
      const browser = await verifyCustomerBrowser(worker.url, token, root, process.env.RELAY_BROWSER_EVIDENCE)
      console.log('CUSTOMER_BROWSER ' + JSON.stringify(browser))
    }
  } finally {
    await worker.stop(result !== undefined)
  }
  if (shared) {
    const localLog = await readFile(join(directory, 'wrangler.log'), 'utf8')
    for (const value of [...shared.handles, ...shared.cookies.map((cookie) => cookie.slice(cookie.indexOf('=') + 1))]) {
      assert.ok(!localLog.includes(value) && logs.every((output) => !output.includes(value)), 'Shared runtime emitted an authorization capability')
    }
  }
  if (!result) return
  await result.outstanding
  const restarted = await start(directory, fixture, true)
  try {
    console.log('CUSTOMER_RESTART ' + JSON.stringify(await resumeCustomer(restarted.url, token, result.restart)))
    if (contactSafety) {
      console.log('CONTACT_SUPPRESSION_RESTART ' + JSON.stringify(await resumeContactSuppression(restarted.url, token, contactSafety.retained)))
    }
    if (process.env.RELAY_BROWSER_EVIDENCE) {
      const browser = await verifyCustomerBrowser(restarted.url, token, root, process.env.RELAY_BROWSER_EVIDENCE)
      console.log('CUSTOMER_BROWSER ' + JSON.stringify(browser))
    }
  } finally {
    await restarted.stop()
  }
  for (const cookie of [...result.cookies, ...(contactSafety?.cookies ?? [])]) {
    const capability = cookie.slice(cookie.indexOf('=') + 1)
    assert.ok(logs.every((output) => !output.includes(capability)), 'Wrangler stdout includes a customer cookie')
    assert.ok(!(await readFile(join(directory, 'wrangler.log'), 'utf8')).includes(capability), 'Wrangler log includes a customer cookie')
  }
  for (const handle of contactSafety?.handles ?? []) {
    assert.ok(logs.every((output) => !output.includes(handle)), 'Wrangler stdout includes an evaluator handle')
    assert.ok(!(await readFile(join(directory, 'wrangler.log'), 'utf8')).includes(handle), 'Wrangler log includes an evaluator handle')
  }
  await scanDirectory(directory)
}

try {
  const source = JSON.parse(await readFile(join(repo, 'wrangler.jsonc'), 'utf8'))
  const config = {
    ...source,
    $schema: join(repo, 'node_modules/wrangler/config-schema.json'),
    main: join(repo, source.main),
    assets: { ...source.assets, directory: join(repo, 'dist') },
  }
  const fixture = { ...config, name: 'relay-runtime-fixture', main: join(repo, 'tests/runtime/fixture.ts') }
  if (process.argv.includes('--synthetic-write-only')) {
    console.log('SYNTHETIC_WRITE ' + JSON.stringify(await verifySyntheticWrite(join(root, 'synthetic-write'))))
  } else if (process.argv.includes('--native-verification-only')) {
    console.log('NATIVE_VERIFICATION ' + JSON.stringify(await verifyNativeRunner(join(root, 'native-verification'))))
  } else if (process.argv.includes('--native-activation-only')) {
    console.log('NATIVE_ACTIVATION ' + JSON.stringify(await verifyNativeActivation(join(root, 'native-activation'))))
  } else if (process.argv.some((item) => ['--customer-demo', '--customer-only', '--browser-only', '--shared-only'].includes(item))) {
    await runCustomer(join(root, 'customer'), fixture, process.argv.includes('--customer-demo'))
  } else {
  const defaultWorker = await start(join(root, 'default'), config)
  try {
    assert.match(defaultWorker.output(), /env\.TENANTS.*TenantCoordinator/)
    const response = await fetch(defaultWorker.url + '/api/health')
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), health)
    const unknown = await fetch(defaultWorker.url + '/api/unknown', { headers: { Accept: 'text/html', 'Sec-Fetch-Mode': 'navigate' } })
    assert.equal(unknown.status, 404)
    assert.doesNotMatch(await unknown.text(), /<!doctype html/i)
    assert.equal((await fetch(defaultWorker.url + '/api/tms')).status, 404)
    for (const path of ['/api/tms', '/api/commands', '/api/authorize', '/api/conversation', '/__runtime/commands', '/__runtime/conversation']) {
      assert.equal((await fetch(defaultWorker.url + path, { method: 'POST' })).status, 404)
    }
    assert.equal((await fetch(defaultWorker.url + '/__runtime/prepare', {
      method: 'POST', headers: { Authorization: `Bearer ${token}` },
    })).status, 404)
    const homepage = await fetch(defaultWorker.url + '/')
    assert.equal(homepage.status, 200)
    assert.match(await homepage.text(), /id="root"/)
    await evaluatorDisabled(defaultWorker.url)
    assert.equal((await customerHttp(defaultWorker.url, '')).status, 404)
  } finally {
    await defaultWorker.stop()
  }
  console.log('Default Wrangler Worker: loopback HTTP 200 health and static HTML, 404 unknown API and diagnostic path, TENANTS binding listed.')

  const fixtureDirectory = join(root, 'fixture')
  await mkdir(fixtureDirectory)
  await writeFile(join(fixtureDirectory, '.dev.vars'), [
    'RELAY_RUNTIME_TESTS=1', 'RELAY_RUNTIME_TOKEN=' + token,
    'TENANT_IDENTITY_KEY=' + identityKey, 'TENANT_ENCRYPTION_KEY=' + encryptionKey, '',
  ].join('\n'), { mode: 0o600 })
  // Materialize the exact previous Worker and test fixture, then open that
  // runtime's state with the current class and unchanged Wrangler migration.
  async function historicalFixture(label: string, checkpoint: string) {
    const legacy = join(root, label)
    const files = execFileSync('git', ['ls-tree', '-r', '--name-only', checkpoint, '--', 'worker', 'tests/runtime'], {
      cwd: repo, encoding: 'utf8',
    }).trim().split('\n').filter((file) => file.endsWith('.ts'))
    for (const file of files) {
      const output = join(legacy, file)
      await mkdir(dirname(output), { recursive: true })
      await writeFile(output, execFileSync('git', ['show', `${checkpoint}:${file}`], { cwd: repo }))
    }
    await symlink(join(repo, 'node_modules'), join(legacy, 'node_modules'))
    return { ...fixture, main: join(legacy, 'tests/runtime/fixture.ts') }
  }

  const v1 = await historicalFixture('legacy-v1', '82a28c7e366ecefcfdb90d4d1c9c06404729362a')
  const v2 = await historicalFixture('legacy-v2', '89144f7b3f20847d8dd8c65a7dd401481d31e508')
  const first = await start(fixtureDirectory, v1)
  let before: Snapshot
  try {
    await request(first.url, '/__runtime/prepare', false)
    const prepared = await request<{ due: number; version: number; workflow: string; jobs: number }>(first.url, '/__runtime/prepare')
    assert.equal(prepared.version, 1)
    assert.equal(prepared.jobs, 13)
    before = await request<Snapshot>(first.url, '/__runtime/snapshot')
    assert.equal(before.state.workflow, prepared.workflow)
    assert.equal(before.state.contact, 'SUPPRESSED')
    assert.equal(before.state.appointment, 'synthetic-afternoon')
    assert.equal(before.state.version, 2)
    assert.equal(before.separate.contact, 'ALLOWED')
    assert.equal(before.followUp.contact, 'SUPPRESSED')
    assert.equal(before.inspection.effects, 1)
    assert.equal(before.inspection.nextAlarm, prepared.due)
    assert.equal(before.inspection.conversations, 3)
    console.log('Two isolated tenants, schema v1, rollback, credential negative controls and one winning parallel update verified. Thirteen durable jobs admitted.')
  } finally {
    await first.stop()
  }

  const restarted = await start(fixtureDirectory, v2)
  type RateEvidence = { a: number; b: number; cooldown: number }
  let rateBefore: RateEvidence
  try {
    const after = await request<Snapshot>(restarted.url, '/__runtime/snapshot')
    assert.deepEqual(after.state, before.state)
    assert.deepEqual(after.separate, before.separate)
    assert.deepEqual(after.followUp, before.followUp)
    assert.equal(after.inspection.effects, 1)
    assert.deepEqual(after.inspection.jobs, before.inspection.jobs)
    assert.equal(before.inspection.version, 1)
    assert.equal(after.inspection.version, 2)
    assert.equal(after.inspection.workflowEvents, before.inspection.workflowEvents)
    assert.equal(after.inspection.conversations, before.inspection.conversations)
    assert.equal(after.inspection.nextAlarm, before.inspection.nextAlarm)
    const finished = await poll(async () => {
      const actual = await request<Snapshot>(restarted.url, '/__runtime/snapshot')
      if (actual.inspection.effects === 11 && actual.inspection.nextAlarm === null) return actual
    }, 20_000, 'scheduled Durable Object alarms')
    assert.ok(finished.inspection.batchSizes.length >= 4)
    assert.ok(finished.inspection.batchSizes.every((size) => size <= 3))
    const jobs = new Map(finished.inspection.jobs.map((job) => [job.key, job]))
    assert.deepEqual(jobs.get('cancelled'), { key: 'cancelled', status: 'cancelled', attempts: 0, due: before.inspection.nextAlarm })
    const interrupted = jobs.get('interrupted')
    assert.equal(interrupted?.status, 'completed')
    assert.equal(interrupted.attempts, 2)
    assert.equal(jobs.get('effect-replay')?.status, 'completed')
    assert.equal(jobs.get('effect-replay')?.attempts, 2)
    assert.equal(jobs.get('exhausted')?.status, 'failed')
    assert.equal(jobs.get('exhausted')?.attempts, 3)
    const repeated = await request<Snapshot>(restarted.url, '/__runtime/replay-alarm')
    assert.deepEqual(repeated.inspection, finished.inspection)
    console.log('Clean restart preserved case, appointment, consent and queued/leased jobs. Scheduled alarms produced ten effects in batches of at most three.')
    console.log('Interrupted lease recovered, a seeded prior effect was deduplicated, exhausted and cancelled jobs did not execute, and explicit duplicate processing added no effect.')
    rateBefore = await request<RateEvidence>(restarted.url, '/__runtime/rate-setup')
    assert.equal(rateBefore.a, 27)
    assert.equal(rateBefore.b, 3)
    console.log('v1 to v2 migration preserved state. Fresh v2 tenant tests verified 27 of 36 concurrent admissions, two charged retry attempts and shared 429 cooldown.')
  } finally {
    await restarted.stop()
  }

  const rateRestart = await start(fixtureDirectory, fixture)
  type CommandBefore = { id: string; digest: string; history: unknown[] }
  let command: CommandBefore
  try {
    const after = await request<RateEvidence>(rateRestart.url, '/__runtime/rate-restart')
    assert.deepEqual(after, rateBefore)
    const migrated = await request<Snapshot>(rateRestart.url, '/__runtime/snapshot')
    assert.equal(migrated.inspection.version, 6)
    assert.deepEqual(migrated.state, before.state)
    assert.deepEqual(migrated.followUp, before.followUp)
    assert.equal(migrated.inspection.jobs.length, 13)
    assert.equal(migrated.inspection.effects, 11)
    console.log('Populated v2 to v5 migration preserved credentials, rate state, cooldown, suppression, appointment and job effects.')
    assert.deepEqual(await request(rateRestart.url, '/__runtime/commands-policy'), { ok: true })
    console.log('Additional policy checks: PIN freshness and binding, prepaid, STOP before dispatch, cooldown wake, tamper rejection, NDR quarantine and stale completion fencing.')
    command = await request<CommandBefore>(rateRestart.url, '/__runtime/commands')
    assert.equal(command.history.length, 1)
    console.log('Native command alarm verified lost-response recovery, deduplicated confirmation, exact replay, STOP and human takeover.')
  } finally {
    await rateRestart.stop()
  }

  const commandRestart = await start(fixtureDirectory, fixture)
  let abrupt: CommandBefore | undefined
  try {
    const after = await request<{ status: { attempts: number; evidence: string }; digest: string; history: unknown[] }>(
      commandRestart.url, '/__runtime/command-restart?id=' + encodeURIComponent(command.id),
    )
    assert.equal(after.status.attempts, 1)
    assert.equal(after.status.evidence, 'ATTRIBUTED')
    assert.equal(after.digest, command.digest)
    assert.deepEqual(after.history, command.history)
    console.log('Clean restart recovered a simulated interrupted dispatch by GET; command envelope, request digest and key were preserved with one POST.')
    abrupt = await request<CommandBefore>(commandRestart.url, '/__runtime/command-abrupt')
    assert.equal(abrupt.history.length, 1)
  } finally {
    await commandRestart.stop(abrupt !== undefined)
  }

  assert.ok(abrupt)
  const crashRestart = await start(fixtureDirectory, fixture)
  try {
    const after = await request<{ status: { attempts: number; evidence: string }; digest: string; history: unknown[] }>(
      crashRestart.url, '/__runtime/command-abrupt-restart?id=' + encodeURIComponent(abrupt.id),
    )
    assert.equal(after.status.attempts, 1)
    assert.equal(after.status.evidence, 'ATTRIBUTED')
    assert.equal(after.digest, abrupt.digest)
    assert.deepEqual(after.history, abrupt.history)
    console.log('Actual SIGKILL during a synthetic POST recovered by GET after the lease; one provider effect and original key persisted.')
  } finally {
    await crashRestart.stop()
  }

  const migrationDirectory = join(root, 'populated-migration')
  await mkdir(migrationDirectory, { recursive: true })
  await writeFile(join(migrationDirectory, '.dev.vars'), await readFile(join(fixtureDirectory, '.dev.vars')), { mode: 0o600 })
  const legacyV3 = await historicalFixture('legacy-v3', '7dcdb349f229275b3f34954becb212fcf80eb4e4')
  const legacyV4 = await historicalFixture('legacy-v4', 'a29cb7ac2c6d17dbf4402d6d9c85f3c35d7a982d')
  const legacyV5 = await historicalFixture('legacy-v5', '8f9e8e69dac0c7a5b5b7895879522d41b67611b8')
  const populatedV3 = await start(migrationDirectory, legacyV3)
  let migratedCommand: CommandBefore | undefined
  try {
    migratedCommand = await request<CommandBefore>(populatedV3.url, '/__runtime/command-abrupt')
    assert.equal(migratedCommand.history.length, 1)
  } finally {
    await populatedV3.stop(migratedCommand !== undefined)
  }
  assert.ok(migratedCommand)
  const migratedV4 = await start(migrationDirectory, legacyV4)
  try {
    const restored = await request<{ status: { attempts: number; evidence: string }; digest: string; history: unknown[] }>(
      migratedV4.url, '/__runtime/command-abrupt-restart?id=' + encodeURIComponent(migratedCommand.id))
    assert.equal(restored.status.evidence, 'ATTRIBUTED')
    assert.equal(restored.status.attempts, 1)
    assert.equal(restored.digest, migratedCommand.digest)
    assert.deepEqual(restored.history, migratedCommand.history)
    assert.deepEqual(await request(migratedV4.url, '/__runtime/commands-policy'), { ok: true })
    console.log('Populated v3 to v4 migration recovered an interrupted command and preserved exact encrypted bytes and provider history.')
  } finally {
    await migratedV4.stop()
  }
  const migratedV5 = await start(migrationDirectory, legacyV5)
  try {
    const restored = await request<{ status: { attempts: number; evidence: string }; digest: string; history: unknown[] }>(
      migratedV5.url, '/__runtime/command-abrupt-restart?id=' + encodeURIComponent(migratedCommand.id))
    assert.equal(restored.status.evidence, 'ATTRIBUTED')
    assert.equal(restored.status.attempts, 1)
    assert.equal(restored.digest, migratedCommand.digest)
    assert.deepEqual(restored.history, migratedCommand.history)
    assert.deepEqual(await request(migratedV5.url, '/__runtime/migration-observed'), { ok: true })
    console.log('Populated v4 to v5 migration preserved command encryption, authorization/projection versions, OBSERVED lock, and rollback on injected migration failure.')
  } finally {
    await migratedV5.stop()
  }
  const migratedV6 = await start(migrationDirectory, fixture)
  try {
    const restored = await request<{ status: { attempts: number; evidence: string }; digest: string; history: unknown[] }>(
      migratedV6.url, '/__runtime/command-abrupt-restart?id=' + encodeURIComponent(migratedCommand.id))
    assert.equal(restored.status.evidence, 'ATTRIBUTED')
    assert.equal(restored.status.attempts, 1)
    assert.equal(restored.digest, migratedCommand.digest)
    assert.deepEqual(restored.history, migratedCommand.history)
    assert.deepEqual(await request(migratedV6.url, '/__runtime/migration-observed'), { ok: true })
    console.log('Populated v5 to v6 migration preserved encrypted command bytes and keyed evidence and rolled back an injected v6 schema collision.')
  } finally {
    await migratedV6.stop()
  }

  const conversationDirectory = join(root, 'conversation')
  await mkdir(conversationDirectory)
  await writeFile(join(conversationDirectory, '.dev.vars'), await readFile(join(fixtureDirectory, '.dev.vars')), { mode: 0o600 })
  const conversation = await start(conversationDirectory, fixture)
  let recovery: {
    scenarios: unknown[]; restartId: string; restartDeadline: number
    reminderId: string; commandConversationId: string; commandId: string; commandDigest: string
    voiceCases: unknown[]; voiceAllowedId: string; voiceRevokedId: string
  }
  try {
    await request(conversation.url, '/__runtime/conversation', false)
    recovery = await request(conversation.url, '/__runtime/conversation')
    assert.equal(recovery.scenarios.length, 35)
    assert.equal(recovery.voiceCases.length, 10)
    console.log('RECOVERY_EVIDENCE ' + JSON.stringify(recovery.scenarios))
    console.log('VOICE_CONSENT_EVIDENCE ' + JSON.stringify(recovery.voiceCases))
  } finally {
    await conversation.stop()
  }
  const conversationRestart = await start(conversationDirectory, fixture)
  try {
    const params = new URLSearchParams({ id: recovery.restartId, reminder: recovery.reminderId,
      command: recovery.commandConversationId, commandId: recovery.commandId, digest: recovery.commandDigest,
      voiceAllowed: recovery.voiceAllowedId, voiceRevoked: recovery.voiceRevokedId })
    assert.deepEqual(await request(conversationRestart.url, '/__runtime/conversation-resume?' + params), {
      deadline: recovery.restartDeadline, proposal: 'reattempt', reminderVerified: true, commandVerified: true, voiceConsentRestartVerified: true,
    })
    console.log('Conversation restart preserved the deadline and collected date, reconstructed the exact prompt and logical ID, delivered one logical reminder and reconciled a seeded interrupted command with one POST total.')
    console.log('Voice permission and revocation survived restart. Replayed and stale permission could not restore revoked consent.')
  } finally {
    await conversationRestart.stop()
  }

  const nativeDirectory = join(root, 'native')
  await mkdir(nativeDirectory, { recursive: true })
  await writeFile(join(nativeDirectory, '.dev.vars'), [
    'RELAY_RUNTIME_TESTS=1', 'RELAY_RUNTIME_TOKEN=' + token, 'RELAY_RUNTIME_NATIVE=1', 'TMS_MUTATIONS_ENABLED=true',
    'TENANT_IDENTITY_KEY=' + identityKey, 'TENANT_ENCRYPTION_KEY=' + encryptionKey, 'OPS_RESOLUTION_KEY=' + operatorKey, '',
  ].join('\n'), { mode: 0o600 })
  const native = await start(nativeDirectory, fixture)
  let nativeEvidence: { originalId: string; digest: string; deadline: number }
  try {
    nativeEvidence = await request(native.url, '/__runtime/native-readiness')
    console.log('Native transport selection with intercepted HTTPS fetch: operator grant, observed acknowledgment/release, fresh confirmation, recovery cutoff and stale reservation verified.')
  } finally {
    await native.stop()
  }
  const nativeRestart = await start(nativeDirectory, fixture)
  try {
    const restored = await request(nativeRestart.url, '/__runtime/native-restart?id=' + encodeURIComponent(nativeEvidence.originalId))
    assert.deepEqual(restored, { digest: nativeEvidence.digest, deadline: nativeEvidence.deadline })
    console.log('Native fixture restart preserved OBSERVED resolution, encrypted original command and recovery cutoff.')
  } finally {
    await nativeRestart.stop()
  }

  const evaluatorDirectory = join(root, 'evaluator')
  await mkdir(evaluatorDirectory)
  const fixtureVars = await readFile(join(fixtureDirectory, '.dev.vars'), 'utf8')
  await writeFile(join(evaluatorDirectory, '.dev.vars'), fixtureVars + 'EVAL_ENABLED=TRUE\n', { mode: 0o600 })
  const malformedGate = await start(evaluatorDirectory, fixture)
  try {
    await evaluatorDisabled(malformedGate.url)
  } finally {
    await malformedGate.stop()
  }
  await writeFile(join(evaluatorDirectory, '.dev.vars'), fixtureVars + 'EVAL_ENABLED=true\n', { mode: 0o600 })
  const evaluator = await start(evaluatorDirectory, fixture, true)
  let evalEvidence: Awaited<ReturnType<typeof verifyEvaluator>> | undefined
  try {
    evalEvidence = await verifyEvaluator(evaluator.url, token)
  } finally {
    await evaluator.stop(evalEvidence !== undefined)
  }
  assert.ok(evalEvidence)
  await evalEvidence.outstanding
  const evaluatorRestart = await start(evaluatorDirectory, fixture, true)
  try {
    const restarted = await resumeEvaluator(evaluatorRestart.url, token, evalEvidence.restart)
    console.log('EVALUATOR_EVIDENCE ' + JSON.stringify({ evidence: evalEvidence.evidence, restarted, defaultDisabled: true, malformedDisabled: true }))
  } finally {
    await evaluatorRestart.stop()
  }
  for (const handle of evalEvidence.handles) {
    assert.ok(logs.every((output) => !output.includes(handle)), 'Wrangler stdout leaked an evaluator handle')
    assert.ok(!(await readFile(join(evaluatorDirectory, 'wrangler.log'), 'utf8')).includes(handle), 'Wrangler debug log leaked an evaluator handle')
  }

  await verifySandboxProbe(join(root, 'sandbox-probe'))
  console.log('Synthetic sandbox checked exact durable admission, scope, same-key replay and one-time consumption.')
  await runCustomer(join(root, 'customer'), fixture)
  console.log('NATIVE_VERIFICATION ' + JSON.stringify(await verifyNativeRunner(join(root, 'native-verification'))))
  console.log('NATIVE_ACTIVATION ' + JSON.stringify(await verifyNativeActivation(join(root, 'native-activation'))))

  console.log('SYNTHETIC_WRITE ' + JSON.stringify(await verifySyntheticWrite(join(root, 'synthetic-write'))))

  for (const output of logs) {
    for (const secret of sensitiveValues) assert.ok(!output.includes(secret), 'Runtime stdout contains a credential')
  }
  await scanDirectory(join(root, 'default'))
  await scanDirectory(fixtureDirectory)
  await scanDirectory(nativeDirectory)
  await scanDirectory(migrationDirectory)
  await scanDirectory(conversationDirectory)
  await scanDirectory(evaluatorDirectory)
  await scanDirectory(join(repo, 'dist'))
  console.log('All Wrangler sessions shut down. Targeted credential markers absent from runtime logs, SQLite state and browser assets.')
  }
} finally {
  await rm(root, { recursive: true, force: true })
}
