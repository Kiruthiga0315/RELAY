import { describe, expect, it } from 'vitest'
import { baseline, eligible, reconcile } from '../../worker/commands/policy'
import { prepareMutation, responseSchemas } from '../../worker/tms/contracts'

const awb = 'synthetic-phase-01f'
const now = Date.parse('2026-12-23T06:00:00Z')
const body = { date: '2026-12-24', slot: 'morning' as const, note: 'Synthetic test' }
const shipment = { awb, status: 'NDR', opted_out: false, timeline: [] }

describe('sandbox shipment evidence', () => {
  it('accepts the observed field shapes without inventing a timeline identity', () => {
    const value = responseSchemas.shipment.parse({
      ...shipment, payment_mode: 'COD', next_attempt: null,
      timeline: [{ event: 'synthetic-fixture', at: '2026-12-23T06:00:00Z' }],
    })
    const request = prepareMutation({ kind: 'reattempt', awb, body }, now)
    if (!request.ok) throw new Error('Invalid synthetic reattempt')
    expect(eligible(request.value, value, now)).toBe(true)
    const before = baseline(request.value, value)
    expect(before.receipts).toEqual([])
    expect(reconcile(request.value, 'synthetic-key', before, {
      ...value, status: 'REATTEMPT_SCHEDULED', next_attempt: body,
    }, now)).toBe('OBSERVED')
    expect(eligible(request.value, { ...value, opted_out: undefined }, now)).toBe(false)
    expect(eligible(request.value, { ...value, status: 'unknown' }, now)).toBe(false)
  })
})

describe('reattempt appointment protection', () => {
  it('requires an explicitly empty appointment and rejects matching, different, and unknown values', () => {
    const request = prepareMutation({ kind: 'reattempt', awb, body }, now)
    if (!request.ok) throw new Error('Invalid synthetic reattempt')
    expect(eligible(request.value, { ...shipment, next_attempt: null }, now)).toBe(true)
    expect(eligible(request.value, { ...shipment, next_attempt: body }, now)).toBe(false)
    expect(eligible(request.value, { ...shipment, next_attempt: { ...body, slot: 'evening' } }, now)).toBe(false)
    expect(eligible(request.value, shipment, now)).toBe(false)
    expect(eligible(request.value, { ...shipment, next_attempt: 'unknown' }, now)).toBe(false)
  })
})
