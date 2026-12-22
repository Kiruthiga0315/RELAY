import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const repo = resolve(import.meta.dirname, '../..')
const root = await mkdtemp(join(tmpdir(), 'relay-runtime-'))
const health = { status: 'ok', service: 'relay', phase: '01A' }
const rawMarkers = [
  'synthetic-relay-runtime-credential-alpha',
  'synthetic-relay-runtime-credential-beta',
]
const token = randomBytes(32).toString('hex')
const identityKey = randomBytes(32).toString('hex')
const encryptionKey = randomBytes(32).toString('hex')
const sensitiveValues = [...rawMarkers, token, identityKey, encryptionKey]
const logs: string[] = []

async function start(directory: string, config: unknown) {
  await mkdir(directory, { recursive: true })
  const configPath = join(directory, 'wrangler.jsonc')
  await writeFile(configPath, JSON.stringify(config), { mode: 0o600 })
  const child = spawn(process.execPath, [
    join(repo, 'node_modules/wrangler/bin/wrangler.js'),
    'dev', '--local', '--ip', '127.0.0.1', '--port', '0',
    '--inspector-port', '0', '--persist-to', join(directory, 'state'), '--config', configPath,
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

  async function stop() {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      process.kill(-child.pid, 'SIGINT')
      const clean = await Promise.race([closed.then(() => true), delay(4_000, false, { ref: false })])
      if (!clean) {
        process.kill(-child.pid, 'SIGKILL')
        await closed
        throw new Error('Wrangler did not stop cleanly')
      }
    }
    const code = await closed
    logs.push(output)
    return code
  }

  try {
    const url = await poll(async () => {
      if (child.exitCode !== null) throw new Error('Wrangler exited before readiness')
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
    signal: AbortSignal.timeout(8_000),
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
      assert.ok(!bytes.includes(secret), `Credential marker found in ${isBrowser ? 'browser asset' : 'local runtime evidence'}`)
    }
  }
}

try {
  const source = JSON.parse(await readFile(join(repo, 'wrangler.jsonc'), 'utf8'))
  const config = {
    ...source,
    $schema: join(repo, 'node_modules/wrangler/config-schema.json'),
    main: join(repo, source.main),
    assets: { ...source.assets, directory: join(repo, 'dist') },
  }
  const defaultWorker = await start(join(root, 'default'), config)
  try {
    assert.match(defaultWorker.output(), /env\.TENANTS.*TenantCoordinator/)
    const response = await fetch(defaultWorker.url + '/api/health')
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), health)
    const unknown = await fetch(defaultWorker.url + '/api/unknown', { headers: { Accept: 'text/html', 'Sec-Fetch-Mode': 'navigate' } })
    assert.equal(unknown.status, 404)
    assert.doesNotMatch(await unknown.text(), /<!doctype html/i)
    assert.equal((await fetch(defaultWorker.url + '/__runtime/prepare', {
      method: 'POST', headers: { Authorization: `Bearer ${token}` },
    })).status, 404)
    const homepage = await fetch(defaultWorker.url + '/')
    assert.equal(homepage.status, 200)
    assert.match(await homepage.text(), /id="root"/)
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
  const fixture = { ...config, name: 'relay-runtime-fixture', main: join(repo, 'tests/runtime/fixture.ts') }
  const first = await start(fixtureDirectory, fixture)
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

  const restarted = await start(fixtureDirectory, fixture)
  try {
    const after = await request<Snapshot>(restarted.url, '/__runtime/snapshot')
    assert.deepEqual(after.state, before.state)
    assert.deepEqual(after.separate, before.separate)
    assert.deepEqual(after.followUp, before.followUp)
    assert.equal(after.inspection.effects, 1)
    assert.deepEqual(after.inspection.jobs, before.inspection.jobs)
    assert.equal(after.inspection.version, before.inspection.version)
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
  } finally {
    await restarted.stop()
  }

  for (const output of logs) {
    for (const secret of sensitiveValues) assert.ok(!output.includes(secret), 'Runtime stdout contains a credential')
  }
  await scanDirectory(root)
  await scanDirectory(join(repo, 'dist'))
  console.log('All Wrangler sessions shut down. Targeted credential markers absent from runtime logs, SQLite state and browser assets.')
} finally {
  await rm(root, { recursive: true, force: true })
}
