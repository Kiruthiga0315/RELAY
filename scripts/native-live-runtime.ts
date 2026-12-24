import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { build } from 'esbuild'
import { convertV4MiniflareOptions, Log, LogLevel, Miniflare } from 'miniflare'
import { liveRoot, privateDirectory, readLiveActivation } from './native-approval.ts'

const repo = resolve(import.meta.dirname, '..')
const liveEntry = join(repo, 'verification/native-worker.ts')
const fixtureEntry = join(repo, 'tests/runtime/native-live-worker.ts')

// Wrangler dev enables diagnostics around the user Worker. Run the same
// pinned Workerd engine with its network and storage diagnostics disabled.
async function main() {
  const [config, persisted] = process.argv.slice(2)
  if (!process.send || !config || !persisted) throw new Error('An isolated launcher child is required')
  await privateDirectory(dirname(config))
  await privateDirectory(persisted)
  const { main: entry, vars } = JSON.parse(await readFile(config, 'utf8'))
  const { token, fixtureCredential } = JSON.parse(await readFile(join(dirname(config), 'control.local.json'), 'utf8'))
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/u.test(token)) throw new Error('Invalid runtime control')
  let bindings: Record<string, unknown>
  if (entry === liveEntry) {
    const root = await liveRoot()
    if (persisted !== join(root, 'state')) throw new Error('The live ledger location is fixed')
    const { approval, credential } = await readLiveActivation(root, true)
    if (vars.LIVE_APPROVAL?.digest !== approval.digest) throw new Error('The reviewed scope changed during startup')
    bindings = { VERIFICATION_MODE: 'live', LIVE_APPROVAL: approval, LIVE_CREDENTIAL: credential }
  } else if (entry === fixtureEntry) {
    bindings = { ...vars, LIVE_CREDENTIAL: fixtureCredential }
  } else throw new Error('Unrecognized verification Worker')

  const { outputFiles } = await build({
    absWorkingDir: repo, entryPoints: [entry], bundle: true, write: false, platform: 'browser',
    external: ['cloudflare:workers'], format: 'esm', logLevel: 'silent',
  })
  const runtime = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1', port: 0, cf: false, log: new Log(LogLevel.NONE),
    unsafeLocalExplorer: false, unsafeObservability: false, unsafeInspectDurableObjects: false, unsafeTriggerHandlers: false,
    resourcePersistencePath: persisted, name: 'relay-native-verification-live', compatibilityDate: '2026-12-17',
    modules: [{ type: 'ESModule', path: 'native-verification.mjs', contents: outputFiles[0].text }],
    durableObjects: { VERIFICATION: { className: 'NativeVerification', useSQLite: true } },
    bindings: { ...bindings, VERIFICATION_TOKEN: token },
  }))
  let stopping = false
  const interrupt = () => {
    stopping = true
    void runtime.dispose().catch(() => { process.exitCode = 1 })
  }
  process.once('SIGINT', interrupt)
  process.once('SIGTERM', interrupt)
  try {
    const address = await runtime.ready
    if (address.protocol !== 'http:' || address.hostname !== '127.0.0.1') throw new Error('Unexpected listener address')
    if (!stopping) console.log('Ready on ' + address.origin)
  } catch {
    if (!stopping) await runtime.dispose()
    throw new Error('Isolated live Worker failed preflight')
  }
}

await main().catch(() => {
  console.error('The isolated live runtime did not start.')
  process.exitCode = 1
})
