import { describe, expect, it, vi } from 'vitest'
import { baseline, canTransition, eligible, reconcile } from '../../worker/commands/policy'
import { hasFreshReservation, mutationUrl, sendMutation } from '../../worker/commands/mutation'
import { decryptCredential, encryptCredential } from '../../worker/tenant/credentials'
import { prepareMutation, type MutationInput, type ReadResponses } from '../../worker/tms/contracts'

const now = Date.parse('2026-12-23T06:00:00Z')
const awb = 'synthetic-awb'
const key = '8b3ff16c-739c-4b05-8b9d-815f333adb3f'
const base = { awb, status: 'NDR', opted_out: false, payment_mode: 'cod' as const, timeline: [] }
function prepare<T extends MutationInput['kind']>(kind: T, body: Extract<MutationInput, { kind: T }>['body']) {
  const result = prepareMutation({ kind, awb, body } as MutationInput, now)
  if (!result.ok) throw new Error('Invalid test case')
  return result.value
}
const date = '2026-12-24'
const appointment = { date, slot: 'morning' }
const reattempt = prepare('reattempt', { ...appointment, slot: 'morning', note: '' })
const address = { line1: 'SYNTHETIC-PRIVATE-ADDRESS', landmark: 'Gate', city: 'Test City', pincode: '123456' }

describe('authorization and evidence predicates', () => {
  it('only permits safe deterministic conversation transitions', () => {
    expect(canTransition('NEW', 'COLLECTING')).toBe(true)
    expect(canTransition('NEW', 'VERIFIED_RESOLVED')).toBe(false)
    expect(canTransition('COLLECTING', 'COMMITTING')).toBe(false)
    expect(canTransition('HUMAN_OWNED', 'COLLECTING')).toBe(false)
    expect(canTransition('CLOSED_NO_REPLY', 'COLLECTING')).toBe(false)
  })

  it('requires authenticated shipment match and known eligibility including date at dispatch', () => {
    expect(eligible(reattempt, { ...base, next_attempt: null }, now)).toBe(true)
    expect(eligible(reattempt, { ...base, awb: undefined }, now)).toBe(false)
    expect(eligible(reattempt, { ...base, status: 'UNKNOWN' }, now)).toBe(false)
    expect(eligible(reattempt, { ...base, opted_out: true }, now)).toBe(false)
    expect(eligible(reattempt, { ...base, next_attempt: null }, Date.parse('2026-12-25T00:00:00Z'))).toBe(false)
  })

  it.each([
    [prepare('reattempt', { ...appointment, slot: 'morning', note: '' }), { status: 'REATTEMPT_SCHEDULED', next_attempt: appointment }],
    [prepare('address', address), { address }],
    [prepare('paymentMode', { mode: 'prepaid' }), { payment_mode: 'prepaid' as const }],
    [prepare('rto', { reason: 'Explicit synthetic refusal' }), { status: 'RTO_CONFIRMED' }],
    [prepare('optOut', {}), { opted_out: true }],
  ])('distinguishes exact observations from an attributable command receipt', (request, effect) => {
    const before = baseline(request, base)
    const after = { ...base, ...effect }
    expect(reconcile(request, key, before, after, now)).toBe('OBSERVED')
    expect(reconcile(request, key, before, { ...after, timeline: [{ id: 'new-effect', idempotency_key: key }] }, now)).toBe('ATTRIBUTED')
    expect(reconcile(request, key, baseline(request, after),
      { ...after, timeline: [{ id: 'new-effect', idempotency_key: key }] }, now)).toBe('OBSERVED')
  })

  it.each([{ date: '2026-12-25', slot: 'morning' }, { date, slot: 'evening' }, { date }])(
    'refuses wrong or incomplete appointments', (next_attempt) => {
      const after = { ...base, status: 'REATTEMPT_SCHEDULED', next_attempt }
      expect(reconcile(reattempt, key, baseline(reattempt, base), after, now)).toBe('INSUFFICIENT')
      expect(reconcile(reattempt, key, baseline(reattempt, base),
        { ...after, timeline: [{ id: 'receipt', idempotency_key: key }] }, now)).toBe('CONFLICT')
    },
  )

  it('requires explicit negative read-back before treating an effect as absent', () => {
    const addressRequest = prepare('address', address)
    const optOut = prepare('optOut', {})
    expect(reconcile(addressRequest, key, baseline(addressRequest, base), base, now)).toBe('INSUFFICIENT')
    expect(reconcile(reattempt, key, baseline(reattempt, base), base, now)).toBe('INSUFFICIENT')
    expect(reconcile(reattempt, key, baseline(reattempt, base), { ...base, next_attempt: null }, now)).toBe('ABSENT')
    const unknownOptOut = { ...base, opted_out: undefined }
    expect(reconcile(optOut, key, baseline(optOut, base), unknownOptOut, now)).toBe('INSUFFICIENT')
  })

  it('requires an explicitly empty appointment before permitting re-attempt replay', () => {
    const before = baseline(reattempt, { ...base, next_attempt: null })
    expect(reconcile(reattempt, key, before, { ...base, next_attempt: appointment }, now)).toBe('INSUFFICIENT')
    expect(reconcile(reattempt, key, before, { ...base, next_attempt: { ...appointment, slot: 'evening' } }, now))
      .toBe('INSUFFICIENT')
  })

  it('keeps mismatching state with a keyed receipt and contradictory receipt identities unresolved', () => {
    const before = baseline(reattempt, base)
    expect(reconcile(reattempt, key, before, {
      ...base, next_attempt: null, timeline: [{ id: 'receipt', idempotency_key: key }],
    }, now)).toBe('CONFLICT')
    expect(reconcile(reattempt, key, before, {
      ...base, status: 'REATTEMPT_SCHEDULED', next_attempt: appointment,
      timeline: [
        { id: 'receipt', idempotency_key: key },
        { id: 'receipt', idempotency_key: 'ed2d7534-96d5-433a-852a-040e6d9d1cea' },
      ],
    }, now)).toBe('CONFLICT')
  })

  it('does not attribute a key added to a pre-dispatch event or ignore a conflicting legacy key', () => {
    const before = baseline(reattempt, { ...base, timeline: [{ id: 'existing-event' }] })
    const after = { ...base, status: 'REATTEMPT_SCHEDULED', next_attempt: appointment }
    expect(reconcile(reattempt, key, before,
      { ...after, timeline: [{ id: 'existing-event', idempotency_key: key }] }, now)).toBe('OBSERVED')
    expect(reconcile(reattempt, key, before, {
      ...after, timeline: [
        { id: 'other-event', idempotency_key: key },
        { id: 'other-event', idempotency_key: 'legacy-key' },
      ],
    }, now)).toBe('CONFLICT')
  })

  it('requires exact address, preserves appointment on opt-out and refuses foreign evidence', () => {
    const addressRequest = prepare('address', address)
    expect(reconcile(addressRequest, key, baseline(addressRequest, base), { ...base, address: { ...address, city: 'Different' } }, now))
      .toBe('ABSENT')
    const optOut = prepare('optOut', {})
    const before: ReadResponses['shipment'] = { ...base, next_attempt: appointment }
    expect(reconcile(optOut, key, baseline(optOut, before), { ...base, opted_out: true }, now)).toBe('INSUFFICIENT')
    expect(reconcile(optOut, key, baseline(optOut, before),
      { ...before, opted_out: true, next_attempt: { ...appointment, slot: 'evening' } }, now)).toBe('CONFLICT')
    expect(reconcile(optOut, key, baseline(optOut, before), { ...before, opted_out: true, awb: 'different' }, now)).toBe('CONFLICT')
  })
})

it('authenticates a sealed command for its tenant and command ID only', async () => {
  const secret = 'ab'.repeat(32)
  const purpose = 'relay:command:synthetic-command'
  const envelope = await encryptCredential(secret, 'tenant-a', reattempt.body, purpose)
  await expect(decryptCredential(secret, 'tenant-a', envelope, purpose)).resolves.toBe(reattempt.body)
  await expect(decryptCredential(secret, 'tenant-b', envelope, purpose)).rejects.toThrow('Credential authentication failed')
  await expect(decryptCredential(secret, 'tenant-a', envelope, 'relay:command:other-command'))
    .rejects.toThrow('Credential authentication failed')
})

describe('synthetic one-attempt mutation transport', () => {
  it('rejects a delayed or backwards-clock reservation', () => {
    expect(hasFreshReservation(1000, 1250)).toBe(true)
    expect(hasFreshReservation(1000, 1251)).toBe(false)
    expect(hasFreshReservation(1000, 999)).toBe(false)
  })
  const rate = { reserve: () => ({ allowed: true as const, consume: () => true }), deferUntil: vi.fn() }
  it('rejects an arbitrary URL before the dispatch primitive is reached', () => {
    expect(() => mutationUrl({ ...reattempt, path: 'https://example.invalid' })).toThrow('Invalid persisted request')
  })

  it.each([200, 302, 400, 429, 500])('does not retry or prematurely verify HTTP %s', async (status) => {
    const fake = vi.fn<typeof fetch>(async () => new Response(null, { status }))
    const result = await sendMutation(fake, mutationUrl(reattempt), 'synthetic-key', reattempt, key, rate, new AbortController().signal, () => true)
    expect(result.kind).toBe(status === 200 ? 'response_unverified' : 'write_uncertain')
    expect(fake).toHaveBeenCalledTimes(1)
    expect(fake.mock.calls[0][1]).toMatchObject({
      method: 'POST', body: reattempt.body, redirect: 'manual', headers: { 'Idempotency-Key': key },
    })
  })

  it('does not invoke the provider if cancellation already happened', async () => {
    const fake = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }))
    const outcome = await sendMutation(fake, mutationUrl(reattempt), 'synthetic-key', reattempt, key, rate, AbortSignal.abort(), () => true)
    expect(outcome).toEqual({ kind: 'not_dispatched' })
    expect(fake).not.toHaveBeenCalled()
  })

  it('keeps both a timeout and a network failure uncertain with one attempt', async () => {
    const slow = vi.fn<typeof fetch>(async () => new Promise(() => {}))
    const failed = vi.fn<typeof fetch>(async () => { throw new Error('Synthetic failure') })
    for (const fake of [slow, failed]) {
      expect(await sendMutation(fake, mutationUrl(reattempt), 'synthetic-key', reattempt, key, rate, AbortSignal.timeout(10), () => true))
        .toEqual({ kind: 'write_uncertain' })
      expect(fake).toHaveBeenCalledTimes(1)
    }
  })
})
