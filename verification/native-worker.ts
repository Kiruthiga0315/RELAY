import { DurableObject } from 'cloudflare:workers'
import { z } from 'zod'
import { validTmsCredential } from '../worker/tms/transport'
import { current, credentialRef, liveApprovalSchema, liveCredentialRef, liveManifestSchema, manifestDigest,
  manifestSchema, matchesLiveApproval, operationId, sha256, type LiveManifest, type VerificationManifest } from './manifest'
import { VerificationRunner, type BoundaryHooks, type FetchBoundary } from './runner'

type Environment = {
  VERIFICATION: DurableObjectNamespace<NativeVerification>
  VERIFICATION_TOKEN?: string
  VERIFICATION_MODE?: string
  APPROVED_MANIFESTS?: string[]
  SYNTHETIC_INTERCEPT?: string
  FIXTURE_CASES?: Record<string, string>
  LIVE_APPROVAL?: unknown
  LIVE_CREDENTIAL?: string
}
type Boundary = { fetch?: FetchBoundary; hooks?: BoundaryHooks; signal?: AbortSignal; count?: () => number }
const scopes = { synthetic: 'relay-native-verification-v1', live: 'relay-native-verification-live-v1' }
const scopeFor = (mode: string | undefined) => mode === 'synthetic' || mode === 'live' ? scopes[mode] : undefined
const maxBytes = 8192
const inputSchema = z.strictObject({
  mode: z.literal('synthetic'), credentialRef: z.literal(credentialRef), manifest: manifestSchema, operation: operationId,
})
const liveInputSchema = z.strictObject({
  mode: z.literal('live'), credentialRef: liveCredentialRef, manifest: liveManifestSchema, operation: operationId,
})
const reply = (value: object, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })
const hidden = () => new Response(null, { status: 404 })

function local(request: Request, env: Environment) {
  const url = new URL(request.url)
  return request.method === 'POST' && url.protocol === 'http:' && url.hostname === '127.0.0.1' &&
    !url.search && ['/run', '/status'].includes(url.pathname) &&
    !!env.VERIFICATION_TOKEN && request.headers.get('Authorization') === 'Bearer ' + env.VERIFICATION_TOKEN
}

async function readInput(request: Request) {
  if (request.headers.get('Content-Type') !== 'application/json' ||
      Number(request.headers.get('Content-Length')) > maxBytes || !request.body) return
  const reader = request.body.getReader()
  const stop = AbortSignal.any([request.signal, AbortSignal.timeout(2000)])
  const cancel = () => { void reader.cancel().catch(() => undefined) }
  stop.addEventListener('abort', cancel, { once: true })
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = '', bytes = 0
  try {
    while (!stop.aborted) {
      const next = await reader.read()
      if (stop.aborted) return
      if (next.done) return JSON.parse(text + decoder.decode()) as unknown
      bytes += next.value.length
      if (bytes > maxBytes) return
      text += decoder.decode(next.value, { stream: true })
    }
  } catch { return undefined }
  finally { stop.removeEventListener('abort', cancel); cancel(); reader.releaseLock() }
}

// Each fixture changes an in-memory response or an unsent request. No case has network access.
function fixtureWire(outbound: Request, name: string) {
  const url = new URL(outbound.url)
  const headers = new Headers(outbound.headers)
  let method = outbound.method
  switch (name) {
    case 'wrong-shipment': url.pathname = '/v1/shipments/relay-verify-synthetic-other'; break
    case 'wrong-method': method = 'HEAD'; break
    case 'wrong-endpoint': url.pathname = '/v1/pincodes/000000'; break
    case 'wrong-origin': url.hostname = 'invalid.test'; break
    case 'unexpected-query': url.searchParams.set('unapproved', '1'); break
    case 'wrong-b01-query': if (url.pathname === '/v1/ndr') url.searchParams.delete('awb'); break
    case 'unauthorized-post': method = 'POST'; break
    case 'method-override': headers.set('X-HTTP-Method-Override', 'POST'); break
    case 'wrong-credential': headers.set('Authorization', 'Bearer synthetic-wrong-verification'); break
    case 'encoded-scope': url.pathname = url.pathname.replace('relay-', '%72elay-'); break
    case 'duplicate-query': url.searchParams.append('page', '2'); break
    case 'wrong-port': url.port = '444'; break
    case 'follow-redirect': return new Request(outbound, { redirect: 'follow' })
    default: return outbound
  }
  return new Request(url, { method, headers, redirect: 'manual', signal: outbound.signal })
}

export class NativeVerification extends DurableObject<Environment> {
  async fetch(request: Request): Promise<Response> {
    if (!local(request, this.env)) return hidden()
    const mode = this.env.VERIFICATION_MODE
    const scope = scopeFor(mode)
    if (!scope || this.ctx.id.name !== scope) return reply({ ok: false, code: 'MODE_DENIED' })
    const raw = await readInput(request)
    if (mode === 'live') return this.runLive(request, raw)
    const parsed = inputSchema.safeParse(raw)
    if (!parsed.success) return reply({ ok: false, code: 'INVALID_AUTHORIZATION' })
    const { manifest, operation } = parsed.data
    const approvals = new Set(this.env.APPROVED_MANIFESTS ?? [])
    const digest = await manifestDigest(manifest)
    if (!approvals.has(digest)) return reply({ ok: false, code: 'APPROVAL_REQUIRED' })
    const boundary = this.fixtureBoundary(manifest, operation, digest)
    const runner = new VerificationRunner(this.ctx.storage, approvals, { mode: 'synthetic', fetch: boundary.fetch }, boundary.hooks)
    return this.respond(request, manifest, operation, runner, boundary)
  }

  private async runLive(request: Request, raw: unknown) {
    const parsed = liveInputSchema.safeParse(raw)
    if (!parsed.success || parsed.data.credentialRef !== parsed.data.manifest.credentialRef) {
      return reply({ ok: false, code: 'INVALID_AUTHORIZATION' })
    }
    const { manifest, operation } = parsed.data
    const approval = liveApprovalSchema.safeParse(this.env.LIVE_APPROVAL)
    const digest = await manifestDigest(manifest)
    if (!approval.success || !matchesLiveApproval(manifest, digest, approval.data, Date.now())) {
      return reply({ ok: false, code: 'APPROVAL_REQUIRED' })
    }
    const credential = this.env.LIVE_CREDENTIAL
    if (!credential || !validTmsCredential(credential) || await sha256(credential) !== manifest.credentialSha256) {
      return reply({ ok: false, code: 'CREDENTIAL_MISMATCH' })
    }
    const boundary = this.liveBoundary(manifest, operation, digest)
    const runner = new VerificationRunner(this.ctx.storage, new Set([approval.data.digest]),
      { mode: 'live', fetch: boundary.fetch, credential }, boundary.hooks)
    return this.respond(request, manifest, operation, runner, boundary)
  }

  protected liveBoundary: (manifest: LiveManifest, operation: z.infer<typeof operationId>, digest: string) => Boundary =
    () => ({ fetch: (outbound) => fetch(outbound) })

  private async respond(request: Request, manifest: VerificationManifest, operation: z.infer<typeof operationId>,
    runner: VerificationRunner, boundary: Boundary) {
    if (new URL(request.url).pathname === '/status') {
      const result = await runner.inspect(manifest)
      return reply(boundary.count ? { ...result, fixtureInvocations: result.ok ? boundary.count() : 0 } : result)
    }
    if (!current(manifest, Date.now())) return reply({ ok: false, code: 'AUTHORIZATION_EXPIRED' })
    const result = await runner.run(manifest, operation, boundary.signal ? AbortSignal.any([request.signal, boundary.signal]) : request.signal)
    return reply(boundary.count && 'evidence' in result ? { ...result, fixtureInvocations: boundary.count() } : result)
  }

  protected fixtureBoundary(manifest: VerificationManifest, operation: z.infer<typeof operationId>, digest: string): Boundary {
    const testCase = this.env.FIXTURE_CASES?.[digest] ?? ''
    const key = 'synthetic-invocations:' + manifest.authorizationId
    let timeShift = 0
    const control = new AbortController()
    const hooks = {
      now: () => Date.now() + timeShift,
      beforeSync: () => {
        if (testCase === 'sync-failure') throw new Error('Injected durability synchronization failure')
      },
      beforeConsumption: () => {
        if (testCase === 'evidence-failure') throw new Error('Injected evidence write failure')
      },
      beforeInvoke: () => {
        if (testCase === 'interrupt') throw new Error('Injected interruption')
        if (testCase === 'late-after-consumption') timeShift = 251
      },
      beforeRateConsumption: () => { if (testCase === 'expired-rate') timeShift = 251 },
      fixtureWire: (outbound: Request) => fixtureWire(outbound, testCase),
    }
    const intercept: FetchBoundary | undefined = this.env.SYNTHETIC_INTERCEPT !== 'fixed-fixture-v1' ? undefined : async (outbound) => {
      const count = (this.ctx.storage.kv.get<number>(key) ?? 0) + 1
      this.ctx.storage.kv.put(key, count)
      const stepKey = `${key}:${operation}`
      const stepCount = (this.ctx.storage.kv.get<number>(stepKey) ?? 0) + 1
      this.ctx.storage.kv.put(stepKey, stepCount)
      if (testCase === 'caller-abort') control.abort()
      if (['timeout','caller-abort','crash'].includes(testCase)) {
        await new Promise<void>((_, reject) => {
          if (outbound.signal.aborted) reject(new Error('Synthetic request interrupted'))
          else outbound.signal.addEventListener('abort', () => reject(new Error('Synthetic request interrupted')), { once: true })
        })
      }
      if (['lost-response','connection-failure'].includes(testCase)) throw new Error('Synthetic provider response unavailable')
      if (testCase === 'late-429-after-timeout' && count === 1) {
        await new Promise((done) => setTimeout(done, 2030))
        return new Response(null, { status: 429, headers: { 'Retry-After': '60' } })
      }
      if (testCase === 'retry-503') return new Response(null, { status: 503 })
      if (testCase === 'retry-backoff') return new Response(null, { status: 503, headers: { 'Retry-After': '1' } })
      if (testCase === 'third-attempt' && stepCount < 3) return new Response(null, { status: 503 })
      if (testCase === 'retry-429' && count === 1) return new Response(null, { status: 429, headers: { 'Retry-After': '1' } })
      if (testCase === 'cooldown') return new Response(null, { status: 429, headers: { 'Retry-After': '60' } })
      if (testCase === 'expire-during-retry') {
        timeShift = manifest.expiresAt - Date.now()
        return new Response(null, { status: 503 })
      }
      if (testCase === 'auth-failure') return new Response(null, { status: 401 })
      if (testCase === 'forbidden') return new Response(null, { status: 403 })
      if (testCase === 'redirect') return Response.redirect('https://invalid.test/', 302)
      if (testCase === 'malformed') return new Response('{')
      return syntheticReply(manifest, operation, testCase)
    }
    return { fetch: intercept, hooks, signal: control.signal, count: () => this.ctx.storage.kv.get<number>(key) ?? 0 }
  }
}

function syntheticReply(manifest: VerificationManifest, operation: z.infer<typeof operationId>, fixture: string) {
  if (operation === 'A01') return Response.json({
    awb: fixture === 'foreign-response' ? 'relay-verify-synthetic-other' : manifest.awb,
    status: fixture === 'ineligible' ? 'DELIVERED' : 'NDR', opted_out: false, timeline: [],
  })
  const event = { awb: manifest.awb, ndr_id: 'synthetic-verification-ndr' }
  return Response.json({ data: fixture === 'conflicting-ndr' ? [event, { ...event, ndr_id: 'synthetic-duplicate' }] : [event],
    next_page: fixture === 'next-page' ? 2 : null })
}

export default {
  fetch(request: Request, env: Environment) {
    const scope = scopeFor(env.VERIFICATION_MODE)
    return scope && local(request, env) ? env.VERIFICATION.getByName(scope).fetch(request) : hidden()
  },
} satisfies ExportedHandler<Environment>
