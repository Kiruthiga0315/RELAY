import { describe, expect, it } from 'vitest'
import worker from '../../worker/app'

it.each([undefined, '', 'TRUE', '1', 'true '])('evaluator gate fails closed for %j without binding a tenant', async (EVAL_ENABLED) => {
  let accessed = false
  const response = await worker.request('/api/eval/conversations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ awb: 'synthetic-shipment', tms_api_key: 'synthetic-key' }),
  }, {
    EVAL_ENABLED,
    get TENANTS() { accessed = true; return undefined },
  })
  expect(response.status).toBe(404)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(accessed).toBe(false)
})

const bindings = {
  DEMO_TMS_API_KEY: 'synthetic-tms-secret',
  TENANT_ENCRYPTION_KEY: 'synthetic-encryption-secret',
  SESSION_SIGNING_KEY: 'synthetic-session-secret',
  OPS_DEMO_PASSWORD: 'synthetic-ops-secret',
}

describe('GET /api/health', () => {
  it('returns HTTP 200 and the exact JSON foundation contract', async () => {
    const response = await worker.request('/api/health')

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toMatch(/^application\/json\b/)
    await expect(response.json()).resolves.toEqual({
      status: 'ok',
      service: 'relay',
      phase: '01A',
    })
  })

  it('omits binding names and values from the response', async () => {
    const response = await worker.request('/api/health', undefined, bindings)
    const body = await response.text()

    expect(response.status).toBe(200)
    for (const [name, value] of Object.entries(bindings)) {
      expect(body).not.toContain(name)
      expect(body).not.toContain(value)
    }
  })

  it('returns HTTP 404 for an unknown API route', async () => {
    const response = await worker.request('/api/unknown')

    expect(response.status).toBe(404)
    expect(await response.text()).not.toContain('"status":"ok"')
  })

  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])(
    'returns HTTP 404 for an unsupported %s health request',
    async (method) => {
      const response = await worker.request('/api/health', { method })

      expect(response.status).toBe(404)
      expect(await response.text()).not.toContain('"status":"ok"')
    },
  )
})
