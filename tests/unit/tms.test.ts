import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTmsClient } from '../../worker/tms/client'
import { classifyMutation, prepareMutation, tmsOrigin } from '../../worker/tms/contracts'
import { retryAfter } from '../../worker/tms/transport'

const credential = 'synthetic-transport-key'
const pin = { valid: true, serviceable: true }
const ndr = (id: string, awb = 'same-shipment') => ({ ndr_id: id, awb })
const envelope = (data: unknown[], next_page: number | null) => ({ data, next_page })
const response = (body: unknown) => Response.json(body)
const validShip = { awb: 'AWB', status: 'UNRECOGNIZED_PROVIDER_STATUS', timeline: [{ type: 'event' }] }
const open = { status: 'open' as const }

function fixture(fetcher: typeof fetch = async () => response(pin), origin = tmsOrigin) {
  let time = Date.parse('2025-12-17T10:00:00Z')
  let cooldown = 0
  const now = () => time
  const events: string[] = []
  const times: number[] = []
  const waits: number[] = []
  const fetch = vi.fn<typeof globalThis.fetch>(async (url, init) => {
    events.push('fetch')
    times.push(time)
    return fetcher(url, init)
  })
  const reserve = vi.fn(() => {
    events.push('reserve')
    return cooldown > time ? { allowed: false as const, retryAt: cooldown } : { allowed: true as const, consume: () => true }
  })
  const client = createTmsClient({
    credential, origin, fetch, rate: { reserve, deferUntil: (until) => { cooldown = Math.max(cooldown, until) } },
    now, random: () => 0.99, sleep: async (ms) => { waits.push(ms); time += ms },
  })
  return { client, fetch, reserve, now, times, events, waits }
}

afterEach(() => vi.useRealTimers())

describe('TMS request and response contracts', () => {
  it('pins the origin, encodes identifier segments, and sends the key only as a bearer header', async () => {
    const awb = 'AWB ñ?#&='
    const { client, fetch, events } = fixture(async () => response({ ...validShip, awb }))
    expect(await client.getShipment(awb)).toMatchObject({ ok: true, value: { awb } })
    const [url, init] = fetch.mock.calls[0]
    const built = new URL(String(url))
    expect(built.origin).toBe(tmsOrigin)
    expect(decodeURIComponent(built.pathname.slice('/v1/shipments/'.length))).toBe(awb)
    expect(built.search).toBe('')
    expect(built.hash).toBe('')
    expect(String(url)).not.toContain(credential)
    expect(init).toMatchObject({ headers: { Authorization: `Bearer ${credential}` }, redirect: 'manual', method: 'GET' })
    expect(events).toEqual(['reserve', 'fetch'])
  })

  it.each(['http://d2fx6o52qv8n2b.cloudfront.net', 'https://invalid.test', tmsOrigin + '@invalid.test', tmsOrigin + '/v1',
    tmsOrigin + '?key=x', 'https://user:pass@d2fx6o52qv8n2b.cloudfront.net'])('rejects non-allowlisted origin %s', async (origin) => {
    const { client, fetch, reserve } = fixture(undefined, origin)
    expect(await client.getShipment('AWB')).toMatchObject({ code: 'CONFIGURATION_ERROR' })
    expect(fetch).not.toHaveBeenCalled()
    expect(reserve).not.toHaveBeenCalled()
  })

  it.each(['..', 'a/b', 'a\\b', '%2f', ' \nabc', '\uD800'])('rejects unsafe path segments before admission', async (awb) => {
    const { client, fetch } = fixture()
    expect(await client.getShipment(awb)).toMatchObject({ code: 'INVALID_REQUEST', dispatch: 'not_dispatched' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('rejects malformed JSON, missing decision fields and mismatched shipment identifiers without retry', async () => {
    for (const body of ['broken', '{"status":"NDR"}', '{"awb":"foreign","status":"NDR","timeline":[]}']) {
      const { client, fetch } = fixture(async () => new Response(body))
      expect(await client.getShipment('AWB')).toMatchObject({ code: 'INVALID_RESPONSE' })
      expect(fetch).toHaveBeenCalledTimes(1)
    }
  })

  it('accepts additive fields without mapping an undocumented status to a success enum', async () => {
    const { client } = fixture(async () => response({ ...validShip, extra: 'synthetic' }))
    expect(await client.getShipment('AWB')).toEqual({ ok: true, value: validShip })
  })

  it('uses six ASCII digits, keeps leading zeroes and rejects absent or contradictory flags', async () => {
    const valid = fixture()
    expect(await valid.client.getPincodeServiceability('012345')).toEqual({ ok: true, value: pin })
    expect(String(valid.fetch.mock.calls[0][0])).toMatch(/\/012345$/)
    for (const value of ['１２３４５６', '12345', '1234567']) {
      expect(await valid.client.getPincodeServiceability(value)).toMatchObject({ code: 'INVALID_REQUEST' })
    }
    for (const body of [{ valid: true }, { valid: true, serviceable: 'true' }, { valid: false, serviceable: true }]) {
      const { client } = fixture(async () => response(body))
      expect(await client.getPincodeServiceability('012345')).toMatchObject({ code: 'INVALID_RESPONSE' })
    }
  })

  it('does not follow a redirect or expose response/error content', async () => {
    const redirected = fixture(async () => Response.redirect('https://invalid.test', 302))
    expect(await redirected.client.getShipment('AWB')).toMatchObject({ code: 'INVALID_RESPONSE', status: 302 })
    expect(redirected.fetch).toHaveBeenCalledTimes(1)
    const error = fixture(async () => { throw new Error(credential + ' provider text') })
    const result = await error.client.getShipment('sensitive-shipment')
    expect(result).toMatchObject({ code: 'TRANSIENT_NETWORK_FAILURE' })
    expect(JSON.stringify(result)).not.toMatch(/synthetic-transport-key|provider text|sensitive-shipment/)
  })

  it('bounds both declared and actual JSON bytes', async () => {
    const declared = fixture(async () => new Response('{}', { headers: { 'content-length': '1048577' } }))
    expect(await declared.client.getShipment('AWB')).toMatchObject({ code: 'INVALID_RESPONSE' })
    const actual = fixture(async () => new Response('x'.repeat(1048577)))
    expect(await actual.client.getShipment('AWB')).toMatchObject({ code: 'INVALID_RESPONSE' })
  })
})

describe('NDR pagination', () => {
  it.each([{ data: [] }, { data: [ndr('single')] }])('terminates on null for a complete empty or one-page result', async ({ data }) => {
    const { client, fetch } = fixture(async () => response(envelope(data, null)))
    expect(await client.listAllNdr(open)).toEqual({ complete: true, nextPage: null, events: data })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('follows short and exact-size pages, dedupes by NDR ID and keeps same-AWB events', async () => {
    const full = Array.from({ length: 50 }, (_, index) => ndr(`record-${index}`))
    const pages = [envelope([ndr('first')], 2), envelope(full, 3), envelope([ndr('first', 'other-awb'), ndr('last')], null)]
    const { client, fetch } = fixture(async () => response(pages.shift()))
    const result = await client.listAllNdr({ ...open, awb: 'A?#&É' })
    expect(result).toMatchObject({ complete: true, nextPage: null })
    expect(result.events).toHaveLength(52)
    expect(result.events[0]).toEqual(ndr('first'))
    for (const [index, [input]] of fetch.mock.calls.entries()) {
      expect(Object.fromEntries(new URL(String(input)).searchParams)).toEqual({
        status: 'open', awb: 'A?#&É', page: String(index + 1), per_page: '50',
      })
    }
  })

  it.each([[1], [2, 1]])('rejects repeated continuations and cycles', async (...cursors) => {
    const { client, fetch } = fixture(async () => response(envelope([ndr('first')], cursors.shift() as number)))
    const result = await client.listAllNdr(open)
    expect(result).toMatchObject({ complete: false, nextPage: null, error: { code: 'PAGINATION_CYCLE' } })
    expect(fetch.mock.calls.length).toBeLessThanOrEqual(2)
  })

  it.each(['https://invalid.test', 0, 2.5, '2'])('rejects malformed continuation %s', async (next) => {
    const { client, fetch } = fixture(async () => response({ data: [], next_page: next }))
    expect(await client.listAllNdr(open)).toMatchObject({ complete: false, error: { code: 'INVALID_RESPONSE' } })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('returns explicit partial state on a later malformed page and continuation on a page budget', async () => {
    const { client } = fixture(async (url) => new URL(String(url)).searchParams.get('page') === '1'
      ? response(envelope([ndr('first')], 2))
      : response({ data: [{ awb: 'missing-id' }], next_page: null }))
    expect(await client.listAllNdr(open)).toMatchObject({
      complete: false, nextPage: 2, events: [ndr('first')], error: { code: 'INVALID_RESPONSE' },
    })
    expect(await client.listAllNdr({ ...open, maxPages: 1 })).toEqual({ complete: false, nextPage: 2, events: [ndr('first')] })
    expect(await client.listAllNdr({ ...open, page: 2 })).toMatchObject({ complete: false, nextPage: 2, events: [] })
  })
})

describe('bounded retries', () => {
  it('reserves every retry before fetch and bounds jitter and retry count', async () => {
    let attempts = 0
    const recovery = fixture(async () => ++attempts < 3 ? new Response(null, { status: 503 }) : response(pin))
    expect(await recovery.client.getPincodeServiceability('123456')).toMatchObject({ ok: true })
    expect(recovery.events).toEqual(['reserve', 'fetch', 'reserve', 'fetch', 'reserve', 'fetch'])
    expect(recovery.waits).toEqual([199, 299])
    const exhausted = fixture(async () => new Response(null, { status: 503 }))
    expect(await exhausted.client.getPincodeServiceability('123456')).toMatchObject({ status: 503, retryable: true })
    expect(exhausted.reserve).toHaveBeenCalledTimes(3)
    expect(exhausted.fetch).toHaveBeenCalledTimes(3)
  })

  it.each([[401, 'AUTHENTICATION_FAILED'], [403, 'AUTHENTICATION_FAILED'], [404, 'NOT_FOUND_OR_INACCESSIBLE'],
    [422, 'PROVIDER_REJECTED']])('does not retry definitive HTTP %s', async (status, code) => {
    const { client, fetch } = fixture(async () => new Response(credential, { status }))
    expect(await client.getShipment('AWB')).toMatchObject({ code, status, retryable: false })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it.each(['2', 'Wed, 17 Dec 2025 10:00:02 GMT'])('respects Retry-After %s', async (header) => {
    let requests = 0
    const { client, times } = fixture(async () => ++requests === 1
      ? new Response(null, { status: 429, headers: { 'Retry-After': header } })
      : response(pin))
    expect(await client.getPincodeServiceability('123456')).toMatchObject({ ok: true })
    expect(times[1] - times[0]).toBe(2000)
  })

  it.each([null, 'invalid', '-1', '9000000000000000000000000'])('defers safely on absent, invalid, or very large delay', async (header) => {
    const { client, fetch, now } = fixture(async () => new Response(null, {
      status: 429, headers: header === null ? {} : { 'Retry-After': header },
    }))
    const retryAt = header?.startsWith('900') ? Number.MAX_SAFE_INTEGER : now() + 60_000
    expect(await client.getPincodeServiceability('123456')).toMatchObject({ code: 'DEFERRED', retryAt })
    expect(await client.getShipment('AWB')).toMatchObject({ code: 'DEFERRED', retryAt, dispatch: 'not_dispatched' })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(retryAfter('Wed, 17 Dec 2025 09:00:00 GMT', now())).toBe(now())
  })

  it('retains an attempted upstream failure when a later reservation is deferred', async () => {
    const { client, fetch, now, reserve } = fixture(async () => new Response(null, { status: 503 }))
    const retryAt = now() + 60_000
    reserve.mockReturnValueOnce({ allowed: true, consume: () => true }).mockReturnValueOnce({ allowed: false, retryAt })
    expect(await client.getShipment('AWB')).toMatchObject({
      code: 'TRANSIENT_NETWORK_FAILURE', dispatch: 'response_received', status: 503, retryAt,
    })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('enforces attempt timeouts, overall deadlines, and propagates cancellation', async () => {
    vi.useFakeTimers()
    const pending = fixture(async () => new Promise(() => {}))
    const timed = pending.client.getShipment('AWB')
    const attempted = expect(timed).resolves.toMatchObject({ code: 'TIMEOUT' })
    await vi.advanceTimersByTimeAsync(6000)
    await attempted
    expect(pending.fetch).toHaveBeenCalledTimes(3)
    vi.useRealTimers()
    const short = fixture(async () => new Promise(() => {}))
    expect(await short.client.getShipment('AWB', { deadline: short.now() + 5 })).toMatchObject({ code: 'TIMEOUT' })
    const controller = new AbortController()
    const cancellable = fixture(async (_url, init) => {
      controller.abort(credential)
      expect(init?.signal?.aborted).toBe(true)
      return new Promise(() => {})
    })
    expect(await cancellable.client.getShipment('AWB', { signal: controller.signal })).toMatchObject({ code: 'ABORTED' })
    expect(cancellable.fetch).toHaveBeenCalledTimes(1)
  })
})

describe('mutation preparation without a dispatch API', () => {
  const now = Date.parse('2025-12-31T18:30:00Z') // Jan 1 in Kolkata
  const reattempt = (date: string, slot: 'morning' | 'afternoon' | 'evening' = 'morning') =>
    prepareMutation({ kind: 'reattempt', awb: 'AWB', body: { date, slot, note: '' } }, now)
  it('accepts real dates and slots relative to the IST midnight and year rollover', () => {
    expect(reattempt('2026-01-01')).toMatchObject({ ok: true })
    expect(reattempt('2026-01-03', 'evening')).toMatchObject({ ok: true })
    expect(prepareMutation({kind: 'reattempt', awb: 'AWB', body: {date:'2026-01-05', slot:'afternoon', note:''}},
      Date.parse('2026-01-01T18:30:00Z'))).toMatchObject({ ok: true })
    expect(reattempt('2025-12-31')).toMatchObject({ ok: false })
    expect(reattempt('2026-01-06')).toMatchObject({ ok: false })
    expect(reattempt('2026-01-04')).toMatchObject({ ok: false })
    expect(reattempt('2026-02-30')).toMatchObject({ ok: false })
    const badSlot = 'night' as 'morning'
    expect(reattempt('2026-01-01', badSlot)).toMatchObject({ ok: false })
    expect(prepareMutation({kind: 'reattempt', awb: 'AWB', body: {date:'2028-02-30', slot:'morning', note:''}},
      Date.parse('2028-02-28T12:00:00Z'))).toMatchObject({ ok: false })
  })
  it('serializes documented bodies and rejects additional address fields and unsupported payment', () => {
    const awb = 'AWB'
    expect(prepareMutation({ kind: 'optOut', awb, body: {} })).toMatchObject({ value: { body: '{}', path: '/v1/shipments/AWB/opt-out' } })
    expect(prepareMutation({ kind: 'rto', awb, body: { reason: 'customer explicitly refused' } })).toMatchObject({ ok: true })
    expect(prepareMutation({ kind: 'paymentMode', awb, body: { mode: 'prepaid' } })).toMatchObject({ value: { body: '{"mode":"prepaid"}' } })
    expect(prepareMutation({ kind: 'paymentMode', awb, body: { mode: 'cod' as 'prepaid' } })).toMatchObject({ ok: false })
    const body = { line1: 'Synthetic lane', landmark: 'Gate', city: 'Test city', pincode: '001234' }
    expect(prepareMutation({ kind: 'address', awb, body })).toMatchObject({ value: { body: JSON.stringify(body) } })
    const extra = { ...body, note: 'unsupported' }
    expect(prepareMutation({ kind: 'address', awb, body: extra })).toMatchObject({ ok: false })
  })
  it('classifies synthetic mutation observations without dispatch or automatic retries', () => {
    expect(classifyMutation({ kind: 'transport_lost', reason: 'timeout' })).toEqual({ kind: 'write_uncertain' })
    expect(classifyMutation({ kind: 'response', status: 503 })).toEqual({ kind: 'write_uncertain' })
    expect(classifyMutation({ kind: 'response', status: 200 })).toEqual({ kind: 'response_unverified', status: 200 })
    expect(classifyMutation({ kind: 'response', status: 422 })).toEqual({ kind: 'write_uncertain' })
    expect(classifyMutation({ kind: 'deferred', retryAt: 123 })).toEqual({ kind: 'deferred', retryAt: 123 })
    expect(classifyMutation({ kind: 'not_dispatched' })).toEqual({ kind: 'not_dispatched' })
    expect(Object.keys(fixture().client)).toEqual(['listNdrPage', 'getShipment', 'getPincodeServiceability', 'listAllNdr'])
  })
})
