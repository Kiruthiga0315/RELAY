import { describe, expect, it, vi } from 'vitest'
import { createTmsClient } from '../../worker/tms/client'
import { prepareMutation, responseSchemas } from '../../worker/tms/contracts'
import { eligible } from '../../worker/commands/policy'

const awb = 'synthetic-02a'
const shipment = { awb, status: 'NDR', opted_out: false, timeline: [] }
const payment = prepareMutation({ kind: 'paymentMode', awb, body: { mode: 'prepaid' } })
if (!payment.ok) throw new Error('Invalid payment fixture')
const request = payment.value

describe('provider payment normalization', () => {
  it.each(['COD', 'cod', 'CoD'])('maps %s to canonical COD and allows payment change', (mode) => {
    const value = responseSchemas.shipment.parse({ ...shipment, payment_mode: mode })
    expect(value.payment_mode).toBe('cod')
    expect(eligible(request, value, Date.now())).toBe(true)
  })
  it.each(['PREPAID', 'prepaid', 'Prepaid'])('maps %s to canonical prepaid', (mode) => {
    const value = responseSchemas.shipment.parse({ ...shipment, payment_mode: mode })
    expect(value.payment_mode).toBe('prepaid')
    expect(eligible(request, value, Date.now())).toBe(false)
  })
  it.each(['cash', '', null, 5, {}, ' COD '])('fails closed for unsupported mode %j', (mode) => {
    const value = responseSchemas.shipment.parse({ ...shipment, payment_mode: mode })
    expect(value.payment_mode).toBeUndefined()
    expect(eligible(request, value, Date.now())).toBe(false)
  })
  it('preserves the official outbound payment payload', () => {
    expect(request.body).toBe('{"mode":"prepaid"}')
  })
})

describe('provider egress cutoff', () => {
  it('prevents a retry after authorization is invalidated during the initial read', async () => {
    let admitted = true
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      admitted = false
      return new Response(null, { status: 503 })
    })
    const client = createTmsClient({ credential: 'synthetic-key', fetch, sleep: async () => {},
      rate: { reserve: () => ({ allowed: true, consume: () => true }), deferUntil: () => {} } })
    expect(await client.getShipment(awb, { admit: () => admitted })).toMatchObject({ ok: false, code: 'ABORTED' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('blocks a reservation when authorization changes immediately before actual fetch', async () => {
    let admitted = true
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(shipment))
    const client = createTmsClient({ credential: 'synthetic-key', fetch,
      rate: { reserve: () => ({ allowed: true, consume: () => { admitted = false; return true } }), deferUntil: () => {} } })
    expect(await client.getShipment(awb, { admit: () => admitted })).toMatchObject({ ok: false, code: 'ABORTED' })
    expect(fetch).not.toHaveBeenCalled()
  })
  it('interrupts a paginated scan before a second page when the deadline has arrived', async () => {
    let now = 100
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      now = 101
      return Response.json({ data: [{ ndr_id: 'synthetic-ndr', awb }], next_page: 2 })
    })
    const client = createTmsClient({ credential: 'synthetic-key', now: () => now, fetch,
      rate: { reserve: () => ({ allowed: true, consume: () => true }), deferUntil: () => {} } })
    expect(await client.listAllNdr({ status: 'open' }, { deadline: 101 })).toMatchObject({ complete: false, nextPage: 2 })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('rechecks the operation deadline immediately before fetch', async () => {
    let now = 1000
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(shipment))
    const client = createTmsClient({ credential: 'synthetic-key', now: () => now, fetch,
      rate: { reserve: () => { queueMicrotask(() => { now = 1001 }); return { allowed: true, consume: () => true } }, deferUntil: () => {} } })
    const result = await client.getShipment(awb, { deadline: 1001 })
    expect(result).toMatchObject({ ok: false, code: 'TIMEOUT', dispatch: 'not_dispatched' })
    expect(fetch).not.toHaveBeenCalled()
  })
  it('does not send with an expired or consumed reservation', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(shipment))
    const client = createTmsClient({ credential: 'synthetic-key', fetch,
      rate: { reserve: () => ({ allowed: true, consume: () => false }), deferUntil: () => {} } })
    expect((await client.getShipment(awb)).ok).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
  })
})
