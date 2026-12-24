import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, open, realpath, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir, userInfo } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { manifestDigest, manifestSchema, operationId, type LiveApproval, type VerificationManifest } from '../verification/manifest.ts'
import { liveRoot, readLiveActivation, reviewLive } from './native-approval.ts'

const repo = resolve(import.meta.dirname, '..')
const Wrangler = join(repo, 'node_modules/wrangler/bin/wrangler.js')
const manifestLimit = 8192

function signalGroup(pid: number, signal: NodeJS.Signals | 0) {
  try { return process.kill(-pid, signal) }
  catch (reason) {
    if ((reason as NodeJS.ErrnoException).code === 'ESRCH') return false
    throw reason
  }
}

export async function startSyntheticVerification(
  stateRoot: string, approved: readonly string[],
  fixtures: Record<string, string> = {}, interception = true, signal?: AbortSignal,
) {
  return startVerification(stateRoot, {
    VERIFICATION_MODE: 'synthetic', APPROVED_MANIFESTS: approved, FIXTURE_CASES: fixtures,
    ...(interception ? { SYNTHETIC_INTERCEPT: 'fixed-fixture-v1' } : {}),
  }, { signal })
}

// Test-only entry. The CLI never selects the test Worker or an alternate live state location.
export async function startLiveActivationFixture(stateRoot: string, approval: LiveApproval | undefined,
  credential: string, fixture = '', interception = true) {
  return startVerification(stateRoot, {
    VERIFICATION_MODE: 'live', LIVE_APPROVAL: approval,
    ...(interception ? { SYNTHETIC_INTERCEPT: 'fixed-fixture-v1' } : {}),
    FIXTURE_CASES: approval ? { [approval.digest]: fixture } : {},
  }, { fixtureCredential: credential, fixture: true })
}

async function startVerification(stateRoot: string, vars: { VERIFICATION_MODE: 'synthetic' | 'live' } & Record<string, unknown>,
  { fixtureCredential, fixture, signal }: { fixtureCredential?: string; fixture?: boolean; signal?: AbortSignal }) {
  signal?.throwIfAborted()
  const canonical = resolve(stateRoot)
  await mkdir(canonical, { recursive: true, mode: 0o700 })
  if (await realpath(canonical) !== canonical) throw new Error('Verification storage path must be canonical')
  if (((await stat(canonical)).mode & 0o077) !== 0) throw new Error('Verification storage is not owner-only')
  const lockPath = join(canonical, 'runner.lock')
  const lock = await open(lockPath, 'wx', 0o600)
  const temporary = await mkdtemp(join(await realpath(tmpdir()), 'relay-native-verification-')).catch(async (reason) => {
    await lock.close()
    await rm(lockPath)
    throw reason
  })
  const release = async () => {
    await rm(temporary, { recursive: true, force: true })
    await lock.close()
    await rm(lockPath)
  }
  const configPath = join(temporary, 'wrangler.jsonc')
  const token = randomBytes(32).toString('hex')
  const live = vars.VERIFICATION_MODE === 'live'
  let child: ReturnType<typeof spawn> | undefined
  let closed: Promise<void> | undefined
  let shutdown: Promise<void> | undefined
  const stop = (abrupt = false) => shutdown ??= shutdownWorker(abrupt)
  async function shutdownWorker(abrupt: boolean) {
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      signalGroup(child.pid, abrupt ? 'SIGKILL' : 'SIGINT')
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        const ended = await Promise.race([closed!.then(() => true), new Promise<false>((done) => { timer = setTimeout(() => done(false), 4000) })])
        if (!ended) signalGroup(child.pid, 'SIGKILL')
      } finally { clearTimeout(timer) }
    }
    if (closed) await closed
    if (live && child?.pid && signalGroup(child.pid, 'SIGKILL')) {
      const deadline = Date.now() + 2000
      while (signalGroup(child.pid, 0)) {
        if (Date.now() >= deadline) throw new Error('Process group remains active; private verification lock retained')
        await delay(20)
      }
    }
    await release()
  }
  try {
    const persisted = join(canonical, 'state')
    if (!live || fixture) await mkdir(persisted, { mode: 0o700, recursive: true })
    if (await realpath(persisted) !== persisted) throw new Error('Verification state cannot be a symlink')
    const logPath = join(temporary, 'wrangler.log')
    await writeFile(configPath, JSON.stringify({
      name: live ? 'relay-native-verification-live' : 'relay-native-verification-local',
      main: join(repo, fixture ? 'tests/runtime/native-live-worker.ts' : 'verification/native-worker.ts'),
      compatibility_date: live ? '2026-12-17' : '2026-12-22', observability: { enabled: false },
      vars,
      durable_objects: { bindings: [{ name: 'VERIFICATION', class_name: 'NativeVerification' }] },
      migrations: [{ tag: 'verification-v1', new_sqlite_classes: ['NativeVerification'] }],
    }), { mode: 0o600 })
    if (live) await writeFile(join(temporary, 'control.local.json'), JSON.stringify({ token, fixtureCredential }), { mode: 0o600 })
    else await writeFile(join(temporary, '.dev.vars'), 'VERIFICATION_TOKEN=' + token + '\n', { mode: 0o600 })
    signal?.throwIfAborted()
    const args = live ? [join(repo, 'scripts/native-live-runtime.ts'), configPath, persisted] :
      [Wrangler, 'dev', '--local', '--ip', '127.0.0.1', '--port', '0', '--inspector-port', '0',
        '--persist-to', persisted, '--config', configPath]
    child = spawn(process.execPath, args, {
      cwd: dirname(configPath), detached: true, stdio: live ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true',
        WRANGLER_LOG_PATH: logPath, CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
        X_LOCAL_EXPLORER: 'false', X_LOCAL_OBSERVABILITY: 'false' },
    })
    closed = new Promise<void>((done) => { child!.once('close', () => done()); child!.once('error', () => done()) })
    await lock.writeFile(JSON.stringify({ launcherPid: process.pid, workerPid: child.pid, ...(live ? { temporary } : {}) }))
    const url = await new Promise<string>((done, fail) => {
      let output = ''
      const timer = setTimeout(() => finish(new Error('Local verification Worker did not start')), 25000)
      const cancelled = () => finish(new Error('Local verification startup cancelled'))
      function finish(error?: Error, address?: string) {
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancelled)
        child!.stdout!.removeListener('data', read)
        child!.stderr!.removeListener('data', read)
        child!.stdout!.resume()
        child!.stderr!.resume()
        if (error) fail(error)
        else done(address!)
      }
      function read(chunk: Buffer) {
        output = (output + chunk.toString()).slice(-16000)
        const observed = output.match(/Ready on (http:\/\/127\.0\.0\.1:\d+)/u)?.[1]
        if (observed) finish(undefined, observed)
      }
      child!.stdout!.on('data', read)
      child!.stderr!.on('data', read)
      signal?.addEventListener('abort', cancelled, { once: true })
      if (signal?.aborted) cancelled()
      void closed!.then(() => finish(new Error('Local verification Worker stopped')))
    })
    return {
      async request(path: 'run' | 'status', body: unknown, signal?: AbortSignal) {
        const deadline = AbortSignal.timeout(10000)
        try {
          const response = await fetch(url + '/' + path, {
            method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
            body: JSON.stringify(body), signal: signal ? AbortSignal.any([deadline, signal]) : deadline,
          })
          if (!response.ok) throw new Error('Local verification request declined')
          return await response.json()
        } finally {
          // A disconnected loopback call is not sufficient to stop Worker retries.
          if (live && (signal?.aborted || deadline.aborted)) await stop(true)
        }
      },
      async queryUnboundRoute(path: string, anonymous = false) {
        const options = anonymous ? { method: 'GET' } : { method: 'POST', headers: { Authorization: 'Bearer ' + token } }
        return (await fetch(url + path, options)).status
      },
      stop,
    }
  } catch (reason) {
    await stop(live && signal?.aborted)
    throw reason
  }
}

async function execute(manifest: VerificationManifest, operation: string,
  start: (signal: AbortSignal) => ReturnType<typeof startVerification>) {
  const controller = new AbortController()
  const interrupt = () => controller.abort()
  process.on('SIGINT', interrupt)
  process.on('SIGTERM', interrupt)
  let runner: Awaited<ReturnType<typeof startVerification>> | undefined
  try {
    runner = await start(controller.signal)
    const result = await runner.request(operation === 'status' ? 'status' : 'run',
      { mode: manifest.mode, credentialRef: manifest.credentialRef, manifest,
        operation: operation === 'status' ? 'A01' : operation }, controller.signal) as { ok?: boolean }
    console.log(JSON.stringify(result))
    if (!result.ok) process.exitCode = 1
  } finally {
    try { await runner?.stop() }
    finally {
      process.removeListener('SIGINT', interrupt)
      process.removeListener('SIGTERM', interrupt)
    }
  }
}

const validOperation = (value: string | undefined): value is 'status' | 'A01' | 'B01' | 'C01' =>
  value === 'status' || operationId.safeParse(value).success

async function main() {
  const [mode, argument, rawOperation, ...extra] = process.argv.slice(2)
  if ((mode === '--approve-live' || mode === '--review-live') && argument === undefined) {
    if (mode === '--approve-live' && (!process.stdin.isTTY || !process.stdout.isTTY)) {
      console.error('Live approval requires an interactive terminal.')
      process.exitCode = 1
      return
    }
    return reviewLive(await liveRoot(), mode === '--approve-live')
  }
  if (mode === '--live' && validOperation(argument) && rawOperation === undefined) {
    const root = await liveRoot()
    const { manifest, approval } = await readLiveActivation(root, argument === 'status')
    return execute(manifest, argument, (signal) => startVerification(root,
      { VERIFICATION_MODE: 'live', LIVE_APPROVAL: approval }, { signal }))
  }
  if (mode !== '--synthetic' || !argument || extra.length || !validOperation(rawOperation)) {
    throw new Error('Invalid native verification command')
  }
  const fileInfo = await stat(argument)
  if (!fileInfo.isFile() || fileInfo.size > manifestLimit) throw new Error('Invalid synthetic manifest')
  const manifest = manifestSchema.parse(JSON.parse(await readFile(argument, 'utf8')))
  const state = join(await realpath(userInfo().homedir), 'RELAY', '.wrangler', 'native-verification-v1')
  const digest = await manifestDigest(manifest)
  return execute(manifest, rawOperation, (signal) => startSyntheticVerification(state, [digest], {}, true, signal))
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main().catch(() => { console.error('Native verification stopped. Check manifest, approval, mode and isolated runner state.'); process.exitCode = 1 })
}
