import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, open, realpath, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir, userInfo } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { manifestDigest, manifestSchema, operationId } from '../verification/manifest.ts'

const repo = resolve(import.meta.dirname, '..')
const Wrangler = join(repo, 'node_modules/wrangler/bin/wrangler.js')
const manifestLimit = 8192

export async function startSyntheticVerification(
  stateRoot: string, approved: readonly string[],
  fixtures: Record<string, string> = {}, interception = true, signal?: AbortSignal,
) {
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
  let child: ReturnType<typeof spawn> | undefined
  let closed: Promise<void> | undefined
  let stopped = false
  async function stop(abrupt = false) {
    if (stopped) return
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      process.kill(-child.pid, abrupt ? 'SIGKILL' : 'SIGINT')
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        const ended = await Promise.race([closed!.then(() => true), new Promise<false>((done) => { timer = setTimeout(() => done(false), 4000) })])
        if (!ended) process.kill(-child.pid, 'SIGKILL')
      } finally { clearTimeout(timer) }
    }
    if (closed) await closed
    stopped = true
    await release()
  }
  try {
    const persisted = join(canonical, 'state')
    await mkdir(persisted, { mode: 0o700, recursive: true })
    if (await realpath(persisted) !== persisted) throw new Error('Verification state cannot be a symlink')
    const logPath = join(temporary, 'wrangler.log')
    await writeFile(configPath, JSON.stringify({
      name: 'relay-native-verification-local', main: join(repo, 'verification/native-worker.ts'),
      compatibility_date: '2026-12-22', observability: { enabled: false },
      vars: {
        VERIFICATION_MODE: 'synthetic', APPROVED_MANIFESTS: approved, FIXTURE_CASES: fixtures,
        ...(interception ? { SYNTHETIC_INTERCEPT: 'fixed-fixture-v1' } : {}),
      },
      durable_objects: { bindings: [{ name: 'VERIFICATION', class_name: 'NativeVerification' }] },
      migrations: [{ tag: 'verification-v1', new_sqlite_classes: ['NativeVerification'] }],
    }), { mode: 0o600 })
    await writeFile(join(temporary, '.dev.vars'), 'VERIFICATION_TOKEN=' + token + '\n', { mode: 0o600 })
    signal?.throwIfAborted()
    child = spawn(process.execPath, [Wrangler, 'dev', '--local', '--ip', '127.0.0.1', '--port', '0',
      '--inspector-port', '0', '--persist-to', persisted, '--config', configPath], {
      cwd: dirname(configPath), detached: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, WRANGLER_SEND_METRICS: 'false',
        WRANGLER_LOG_PATH: logPath, CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false' },
    })
    closed = new Promise<void>((done) => { child!.once('close', () => done()); child!.once('error', () => done()) })
    await lock.writeFile(JSON.stringify({ launcherPid: process.pid, workerPid: child.pid }))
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
        const response = await fetch(url + '/' + path, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify(body), signal: signal ? AbortSignal.any([deadline, signal]) : deadline,
        })
        if (!response.ok) throw new Error('Local verification request declined')
        return response.json()
      },
      async queryUnboundRoute(path: string) {
        return (await fetch(url + path, { method: 'POST', headers: { Authorization: 'Bearer ' + token } })).status
      },
      stop,
    }
  } catch (reason) {
    await stop()
    throw reason
  }
}

async function main() {
  const [mode, file, rawOperation, ...extra] = process.argv.slice(2)
  if (mode !== '--synthetic' || !file || extra.length || (rawOperation !== 'status' && !operationId.safeParse(rawOperation).success)) {
    throw new Error('Usage: node scripts/native-verification.ts --synthetic <manifest> <A01|B01|C01|status>')
  }
  const fileInfo = await stat(file)
  if (!fileInfo.isFile() || fileInfo.size > manifestLimit) throw new Error('Invalid synthetic manifest')
  const parsed = manifestSchema.safeParse(JSON.parse(await readFile(file, 'utf8')))
  if (!parsed.success) throw new Error('Invalid synthetic manifest')
  const manifest = parsed.data
  // OS account home, not an environment override or the caller's checkout location.
  const home = await realpath(userInfo().homedir)
  const state = join(home, 'RELAY', '.wrangler', 'native-verification-v1')
  const controller = new AbortController()
  const interrupt = () => controller.abort()
  process.on('SIGINT', interrupt)
  process.on('SIGTERM', interrupt)
  let runner: Awaited<ReturnType<typeof startSyntheticVerification>> | undefined
  try {
    runner = await startSyntheticVerification(state, [await manifestDigest(manifest)], {}, true, controller.signal)
    const operation = rawOperation === 'status' ? 'A01' : rawOperation
    const result = await runner.request(rawOperation === 'status' ? 'status' : 'run',
      { mode: 'synthetic', credentialRef: manifest.credentialRef, manifest, operation }, controller.signal) as { ok?: boolean }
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

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main().catch(() => { console.error('Synthetic verification stopped. Check manifest, mode and isolated runner state.'); process.exitCode = 1 })
}
