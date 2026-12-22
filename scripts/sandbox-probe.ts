import { lstat, readFile, realpath, writeFile } from 'node:fs/promises'
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { isAbsolute, resolve } from 'node:path'
import { build } from 'esbuild'
import { convertV4MiniflareOptions, Log, LogLevel, Miniflare, Response as LocalResponse } from 'miniflare'

const origin = 'https://d2fx6o52qv8n2b.cloudfront.net'
const repo = resolve(import.meta.dirname, '..')
type ProbeMode = 'discover' | 'reattempt' | 'replay'

async function privateJson(directory: string, name: string) {
  const path = resolve(directory, name)
  const stats = await lstat(path)
  if (!stats.isFile() || (stats.mode & 0o077) !== 0) throw new Error('Private input required')
  return JSON.parse(await readFile(path, 'utf8'))
}

export async function runSandboxProbe(directory: string, mode: ProbeMode, providerFetch: typeof fetch = fetch) {
  if (!isAbsolute(directory)) throw new Error('Private state directory required')
  const canonical = await realpath(directory)
  if (canonical === repo || canonical.startsWith(`${repo}/`) || ((await lstat(canonical)).mode & 0o077) !== 0) {
    throw new Error('Use a private state directory outside the repository')
  }
  const { credential, identityKey, encryptionKey, label } = await privateJson(canonical, 'tenant.local.json')
  const { awb } = await privateJson(canonical, 'shipment.local.json')
  if (typeof credential !== 'string' || !/^[A-Za-z0-9._~+/-]{1,4090}=*$/.test(credential) ||
      typeof awb !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(awb)) throw new Error('Invalid private probe scope')
  const approval = mode === 'discover' ? undefined : await privateJson(canonical, `${mode}.approval.json`)
  if (approval && (approval.tenantLabel !== label || approval.awb !== awb || approval.slot !== 'afternoon' ||
      typeof approval.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(approval.date) ||
      approval.note !== 'RELAY Phase 01F synthetic verification')) throw new Error('Invalid reattempt approval scope')
  if (mode === 'replay' && (typeof approval.commandId !== 'string' || !/^[0-9a-f-]{36}$/.test(approval.commandId))) {
    throw new Error('A replay requires the approved command identity')
  }
  const original = mode === 'replay' ? await privateJson(canonical, 'reattempt.attempt.json') : undefined
  if (mode === 'replay' && (!original || typeof original.requestDigest !== 'string' ||
      typeof original.keyDigest !== 'string' || !/^[0-9a-f]{64}$/.test(original.requestDigest) ||
      !/^[0-9a-f]{64}$/.test(original.keyDigest))) throw new Error('Valid original dispatch evidence is required')
  const scope = approval ? {
    tenant: createHmac('sha256', Buffer.from(identityKey, 'hex')).update(JSON.stringify(['relay:tenant:v1', credential])).digest('hex'),
    date: approval.date, slot: approval.slot, note: approval.note, mode,
    ...(mode === 'replay' ? { commandId: approval.commandId } : {}),
  } : undefined
  const exactBody = scope && JSON.stringify({ date: scope.date, slot: scope.slot, note: scope.note })
  const { compatibility_date: compatibilityDate } = JSON.parse(await readFile(resolve(repo, 'wrangler.jsonc'), 'utf8'))
  const { outputFiles } = await build({
    absWorkingDir: repo, entryPoints: ['tests/runtime/sandbox-worker.ts'],
    bundle: true, write: false, platform: 'browser', external: ['cloudflare:workers'], format: 'esm', logLevel: 'silent',
  })
  const trace: { operation: string; status: number | null; ms: number }[] = []
  let bridgeCalls = 0
  let originalBytesAndKey = false
  const session = randomBytes(32).toString('hex')
  const runtime = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1', port: 0, cf: false, log: new Log(LogLevel.NONE),
    resourcePersistencePath: resolve(canonical, 'state'),
    name: 'relay-phase-01f-probe', compatibilityDate,
    modules: [{ type: 'ESModule', path: 'sandbox-worker.mjs', contents: outputFiles[0].text }],
    durableObjects: { TENANTS: { className: 'TenantCoordinator', useSQLite: true } },
    bindings: {
      TENANT_IDENTITY_KEY: identityKey, TENANT_ENCRYPTION_KEY: encryptionKey,
      RELAY_PROBE_CREDENTIAL: credential, RELAY_PROBE_AWB: awb,
      RELAY_PROBE_SESSION: session,
      ...(scope ? { RELAY_PROBE_SCOPE: scope } : {}),
    },
    serviceBindings: {
      async RELAY_PROBE_TRANSPORT(request) {
        bridgeCalls += 1
        const url = new URL(request.url)
        const isShipment = url.pathname === `/v1/shipments/${encodeURIComponent(awb)}` && !url.search
        const ndrParams = [...url.searchParams.keys()]
        const isNdr = url.pathname === '/v1/ndr' && url.searchParams.get('status') === 'open' &&
          url.searchParams.get('per_page') === '50' && /^[1-9]\d{0,8}$/.test(url.searchParams.get('page') ?? '') &&
          ndrParams.length === new Set(ndrParams).size &&
          ndrParams.every((key) => ['status', 'per_page', 'page', 'awb'].includes(key)) &&
          (url.searchParams.get('awb') === null || url.searchParams.get('awb') === awb)
        const isReattempt = scope && request.method === 'POST' &&
          url.pathname === `/v1/shipments/${encodeURIComponent(awb)}/reattempt` && !url.search &&
          request.headers.get('Content-Type') === 'application/json'
        if (url.origin !== origin || url.username || url.password || url.hash ||
            request.headers.get('Authorization') !== `Bearer ${credential}` ||
            (!isReattempt && (request.method !== 'GET' || (!isShipment && !isNdr)))) return new LocalResponse(null, { status: 403 })

        const started = performance.now()
        const operation = isReattempt ? `${mode} POST` : isShipment ? 'shipment GET' : 'NDR GET'
        const headers = { Authorization: `Bearer ${credential}`, Accept: 'application/json' }
        let body: string | undefined
        let key: string | undefined
        let deadline = Date.now() + 1_500
        if (isReattempt) {
          deadline = Number(request.headers.get('X-Relay-Probe-Deadline'))
          if (!Number.isSafeInteger(deadline) || deadline <= Date.now() || deadline > Date.now() + 1_500) {
            return new LocalResponse(null, { status: 403 })
          }
          body = await request.text()
          key = request.headers.get('Idempotency-Key') ?? undefined
          if (body !== exactBody || !key || !/^[0-9a-f-]{36}$/.test(key) || request.signal.aborted) {
            return new LocalResponse(null, { status: 403 })
          }
          const sha = (value: string) => createHash('sha256').update(value).digest('hex')
          const requestDigest = sha(body)
          const keyDigest = sha(key)
          if (original && (original.requestDigest !== requestDigest || original.keyDigest !== keyDigest)) {
            return new LocalResponse(null, { status: 403 })
          }
          try {
            await writeFile(resolve(canonical, `${mode}.attempt.json`), JSON.stringify({
              at: new Date().toISOString(), requestDigest, keyDigest,
            }), { mode: 0o600, flag: 'wx' })
          } catch {
            return new LocalResponse(null, { status: 403 })
          }
          if (request.signal.aborted || deadline <= Date.now()) return new LocalResponse(null, { status: 503 })
          originalBytesAndKey = original !== undefined
        }
        try {
          const remaining = deadline - Date.now()
          if (remaining <= 0 || request.signal.aborted) return new LocalResponse(null, { status: 503 })
          const response = await providerFetch(url, {
            method: request.method, redirect: 'manual',
            signal: AbortSignal.any([request.signal, AbortSignal.timeout(remaining)]), body,
            headers: key ? { ...headers, 'Content-Type': 'application/json', 'Idempotency-Key': key } : headers,
          })
          trace.push({ operation, status: response.status, ms: Math.round(performance.now() - started) })
          const responseHeaders = Object.fromEntries(response.headers)
          return new LocalResponse(response.body, { status: response.status, headers: responseHeaders })
        } catch {
          trace.push({ operation, status: null, ms: Math.round(performance.now() - started) })
          return new LocalResponse(null, { status: 503 })
        }
      },
    },
  }))
  try {
    const response = await runtime.dispatchFetch(`http://127.0.0.1/${mode}`, {
      method: mode === 'discover' ? 'GET' : 'POST', headers: { Authorization: `Bearer ${session}` },
    })
    if (!response.ok) throw new Error('Private probe returned a runtime error')
    const report = JSON.stringify({ [mode]: await response.json(), bridgeCalls, trace,
      ...(mode === 'replay' ? { originalBytesAndKey } : {}),
    }, null, 2)
    if ([credential, identityKey, encryptionKey, awb, session].some((value) => report.includes(value))) throw new Error('Unsafe output')
    return report
  } finally {
    await runtime.dispose()
  }
}

if (import.meta.main) {
  const directory = process.argv[2]
  const mode = process.argv[3] ?? 'discover'
  if (process.argv.length > 4 || !directory || (mode !== 'discover' && mode !== 'reattempt' && mode !== 'replay')) {
    console.error('Provide the private state directory and a valid probe mode.')
    process.exitCode = 1
  } else {
    runSandboxProbe(directory, mode).then(console.log, (error: unknown) => {
      const category = error instanceof Error ? error.name : 'UnknownError'
      const code = typeof error === 'object' && error && 'code' in error && typeof error.code === 'string' &&
        /^[A-Z_0-9]+$/.test(error.code) ? error.code : undefined
      console.error('Sandbox application probe stopped before producing a sanitized report.', category, code ?? '')
      process.exitCode = 1
    })
  }
}
