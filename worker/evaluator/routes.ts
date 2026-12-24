import { Hono } from 'hono'
import { z } from 'zod'
import { messageLimit } from '../ai/contracts'
import { resolveTenant, type TenantEnv } from '../tenant/identity'
import { readRequest } from '../tms/contracts'
import { validTmsCredential } from '../tms/transport'
import { openEvaluatorHandle } from './handle'

export type EvaluatorEnv = TenantEnv & { EVAL_ENABLED?: string }

const base = '/api/eval/conversations'
const messages = '/api/eval/conversations/:handle/messages'
const limit = 8_192
const bodyBudgetMs = 2_000
const requestBudgetMs = 15_000
const initialization = z.strictObject({
  awb: z.string().refine((awb) => readRequest.safeParse({ operation: 'shipment', awb }).success),
  tms_api_key: z.string().refine(validTmsCredential),
})
const message = z.strictObject({
  text: z.string().max(messageLimit).refine((text) => !!text.trim() && !/\p{Surrogate}/u.test(text)),
})
const errorStatus = {
  INVALID: 400, NOT_FOUND: 404, INELIGIBLE: 422, PROVIDER_UNAVAILABLE: 502, BUSY: 409, STALE: 409, INTERLEAVED: 409,
} as const
type PublicError = keyof typeof errorStatus

async function input(request: Request): Promise<{ status: 400 | 408 | 413 | 415 } | { body: unknown }> {
  const media = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
  const encoding = request.headers.get('content-encoding')
  if ((media && media !== 'application/json') || (encoding && encoding.toLowerCase() !== 'identity')) return { status: 415 as const }
  if (Number(request.headers.get('content-length')) > limit) return { status: 413 as const }
  const reader = request.body?.getReader()
  if (!reader) return { status: 400 as const }
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(bodyBudgetMs)])
  const cancel = () => { void reader.cancel().catch(() => undefined) }
  signal.addEventListener('abort', cancel, { once: true })
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let size = 0
  let json = ''
  try {
    while (!signal.aborted) {
      const chunk = await reader.read()
      if (signal.aborted) break
      if (chunk.done) return { body: JSON.parse(json + decoder.decode()) as unknown }
      size += chunk.value.byteLength
      if (size > limit) return { status: 413 as const }
      json += decoder.decode(chunk.value, { stream: true })
    }
    return { status: 408 as const }
  } catch {
    return { status: signal.aborted ? 408 as const : 400 as const }
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
    reader.releaseLock()
  }
}

function failed(code: PublicError) {
  return Response.json({ error: code }, { status: errorStatus[code] })
}

function inputError(status: 400 | 408 | 413 | 415) {
  return Response.json({ error: 'INVALID' }, { status })
}

async function bounded(operation: () => Promise<Response>, signal: AbortSignal) {
  const active = AbortSignal.any([signal, AbortSignal.timeout(requestBudgetMs)])
  const expired = Response.json({ error: 'PROVIDER_UNAVAILABLE' }, { status: 504 })
  if (active.aborted) return expired
  let abort = () => {}
  try {
    const timeout = new Promise<Response>((resolve) => { abort = () => resolve(expired) })
    active.addEventListener('abort', abort, { once: true })
    return await Promise.race([operation(), timeout])
  } catch {
    return Response.json({ error: 'UNAVAILABLE' }, { status: 503 })
  } finally {
    active.removeEventListener('abort', abort)
  }
}

export const evaluator = new Hono<{ Bindings: EvaluatorEnv }>()

evaluator.use('/api/eval/*', async (c, next) => {
  if (c.env?.EVAL_ENABLED !== 'true') {
    return c.json({ error: 'NOT_FOUND' }, 404, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
  }
  await next()
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
})

evaluator.post(base, ({ req, env }) => bounded(async () => {
  const value = await input(req.raw)
  if ('status' in value) return inputError(value.status)
  const parsed = initialization.safeParse(value.body)
  if (!parsed.success) return failed('INVALID')
  const tenant = await resolveTenant(env, parsed.data.tms_api_key)
  const result = await tenant.startEvaluation(parsed.data.awb)
  return result.ok ? Response.json({ conversation_id: result.handle, messages: result.messages }) : failed(result.code)
}, req.raw.signal))

evaluator.post(messages, ({ req, env }) => bounded(async () => {
  const handle = req.param('handle')
  const route = await openEvaluatorHandle(env.TENANT_ENCRYPTION_KEY, handle)
  if (!route || !env.TENANTS) return failed('NOT_FOUND')
  const value = await input(req.raw)
  if ('status' in value) return inputError(value.status)
  const parsed = message.safeParse(value.body)
  if (!parsed.success) return failed('INVALID')
  const result = await env.TENANTS.getByName(route.tenant).evaluateMessage(route.id, handle, parsed.data.text)
  return result.ok ? Response.json({ messages: result.messages }) : failed(result.code)
}, req.raw.signal))

evaluator.all(base, (c) => c.json({ error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'POST' }))
evaluator.all(messages, (c) => c.json({ error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'POST' }))
