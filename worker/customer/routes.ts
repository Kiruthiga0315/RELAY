import { Hono } from 'hono'
import type { TenantEnv } from '../tenant/identity'
import { openCustomerAuthorization } from './authorization'
import type { CustomerAuthorization } from './authorization'
import { acknowledge, cookieName, customerTurn, localeRequest } from './contract'

type Env = TenantEnv & { CUSTOMER_ENABLED?: string }
type Variables = { customer: CustomerAuthorization }
const path = '/api/customer/v1'
export const customer = new Hono<{ Bindings: Env; Variables: Variables }>()

customer.use(`${path}/*`, async (c, next) => {
  try {
    if (c.env?.CUSTOMER_ENABLED !== 'true') return c.json({ error: 'UNAVAILABLE' }, 404, { 'Cache-Control': 'no-store' })
    if (c.req.method !== 'GET' && c.req.header('Origin') !== new URL(c.req.url).origin) {
      return c.json({ error: 'FORBIDDEN' }, 403, { 'Cache-Control': 'no-store' })
    }
    const values = (c.req.header('Cookie') ?? '').split(';').map((entry) => entry.trim())
      .filter((entry) => entry.startsWith(cookieName + '='))
    const auth = values.length === 1 ? await openCustomerAuthorization(c.env.TENANT_ENCRYPTION_KEY, values[0].slice(cookieName.length + 1)) : null
    if (!auth || !c.env.TENANTS) return c.json({ error: 'UNAUTHORIZED' }, 401, { 'Cache-Control': 'no-store' })
    c.set('customer', auth)
    await next()
    c.header('Cache-Control', 'no-store')
    c.header('Referrer-Policy', 'no-referrer')
  } catch {
    return c.json({ error: 'UNAVAILABLE' }, 503, { 'Cache-Control': 'no-store' })
  }
})

async function smallJson(request: Request): Promise<unknown> {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return null
  if (Number(request.headers.get('Content-Length')) > 8192) return null
  const reader = request.body?.getReader()
  if (!reader) return null
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(2000)])
  const cancel = () => { void reader.cancel().catch(() => undefined) }
  signal.addEventListener('abort', cancel, { once: true })
  let result = '', size = 0
  try {
    while (!signal.aborted) {
      const chunk = await reader.read()
      if (signal.aborted) return null
      if (chunk.done) return JSON.parse(result + decoder.decode()) as unknown
      size += chunk.value.length
      if (size > 8192) return null
      result += decoder.decode(chunk.value, { stream: true })
    }
    return null
  } catch { return null }
  finally {
    signal.removeEventListener('abort', cancel)
    cancel()
    reader.releaseLock()
  }
}

function failed(code: string) {
  return Response.json({ error: code }, { status: code === 'UNAUTHORIZED' ? 401 : code === 'INVALID' ? 400 :
    code === 'UNAVAILABLE' || code === 'PROVIDER_UNAVAILABLE' ? 503 : 409 })
}

customer.get(`${path}/conversation`, async (c) => {
  const auth = c.get('customer')
  const result = await c.env.TENANTS!.getByName(auth.tenant).readCustomer(auth)
  return result.ok ? c.json(result) : failed(result.code)
})
customer.post(`${path}/turn`, async (c) => {
  const input = customerTurn.safeParse(await smallJson(c.req.raw))
  if (!input.success) return failed('INVALID')
  const auth = c.get('customer')
  const result = await c.env.TENANTS!.getByName(auth.tenant).turnCustomer(auth, c.req.header('X-Relay-Conversation'), input.data)
  return result.ok ? c.json(result) : failed(result.code)
})
customer.post(`${path}/ack`, async (c) => {
  const request = acknowledge.safeParse(await smallJson(c.req.raw))
  if (!request.success) return failed('INVALID')
  const auth = c.get('customer')
  const result = await c.env.TENANTS!.getByName(auth.tenant).ackCustomer(auth, c.req.header('X-Relay-Conversation'), request.data.ids)
  return result.ok ? c.json({ acknowledged: true }) : failed(result.code)
})
customer.post(`${path}/locale`, async (c) => {
  const request = localeRequest.safeParse(await smallJson(c.req.raw))
  if (!request.success) return failed('INVALID')
  const auth = c.get('customer')
  const result = await c.env.TENANTS!.getByName(auth.tenant).localeCustomer(auth, c.req.header('X-Relay-Conversation'), request.data.locale)
  return result.ok ? c.json(result) : failed(result.code)
})
