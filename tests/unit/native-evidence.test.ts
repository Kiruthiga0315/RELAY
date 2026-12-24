import { describe, expect, it } from 'vitest'
import { responseSchemas } from '../../worker/tms/contracts'
import { projectNdrEvidence, projectShipmentEvidence, publicNdrEvidence, publicShipmentEvidence } from '../../verification/evidence'

const awb = 'synthetic-dedicated-awb'
const credential = 'synthetic-private-credential'
const reason = 'CUSTOMER_NOT_REACHABLE'
const date = '2026-12-24'
const at = '2026-12-23T14:25:00.123+05:30'
const shipment = { awb, status: 'NDR', opted_out: false, payment_mode: 'COD', timeline: [] }
const event = { awb, ndr_id: 'synthetic-event-id', reason_code: reason }

const projectShipment = (fields: Record<string, unknown> = {}) =>
  projectShipmentEvidence(responseSchemas.shipment.parse({ ...shipment, ...fields }), awb, credential)
const projectNdr = (data: unknown[] = [event], next_page: number | null = null) =>
  projectNdrEvidence(responseSchemas.ndr.parse({ data, next_page }), awb, credential)

describe('A01 bounded shipment projection', () => {
  it('records exact identity without retaining it and distinguishes explicit null from absence', () => {
    const explicit = projectShipment({ next_attempt: null })!
    expect(explicit).toMatchObject({ version: 1, shipmentMatches: true, status: 'NDR', optedOut: false,
      paymentMode: 'cod', appointment: { state: 'null' }, timeline: { count: 0, entries: [] } })
    expect(projectShipment()?.appointment).toEqual({ state: 'missing' })
    expect(JSON.stringify(explicit)).not.toContain(awb)
  })

  it('retains only the validated appointment date and slot, privately', () => {
    const projected = projectShipment({ next_attempt: { date, slot: 'afternoon', note: 'synthetic-sensitive-note' },
      payment_mode: 'PREPAID' })!
    expect(projected.appointment).toEqual({ state: 'validated', date, slot: 'afternoon' })
    expect(projected.paymentMode).toBe('prepaid')
    expect(JSON.stringify(projected)).not.toContain('synthetic-sensitive-note')
    expect(publicShipmentEvidence(projected).appointmentState).toBe('validated')
    expect(JSON.stringify(publicShipmentEvidence(projected))).not.toContain(date)
  })

  it.each([
    { date: '2026-02-30', slot: 'morning' },
    { date, slot: 'midnight' },
    { date, slot: null },
    date,
  ])('marks malformed non-null appointments invalid', (next_attempt) => {
    expect(projectShipment({ next_attempt })?.appointment).toEqual({ state: 'invalid' })
  })

  it('records types and bounded values for observed timeline field names', () => {
    const projection = projectShipment({ timeline: [
      { event: 'ndr', at, customer_name: 'synthetic-person', transaction_id: 'synthetic-unsupported-attribution' },
      { event: 'reattempt' },
      { event: 'CUSTOMER_FIRST_LAST', at: 123, 'synthetic-private-key-name': 'hidden' },
    ] })!
    expect(projection.timeline).toEqual({ count: 3, truncated: false, attribution: 'undocumented', entries: [
      { event: { type: 'string', state: 'retained', value: 'ndr' }, at: { type: 'string', state: 'retained', value: at } },
      { event: { type: 'string', state: 'retained', value: 'reattempt' }, at: { state: 'missing' } },
      { event: { type: 'string', state: 'unsupported' }, at: { type: 'number', state: 'invalid' } },
    ] })
    const sanitized = JSON.stringify(publicShipmentEvidence(projection))
    for (const excluded of ['CUSTOMER_FIRST_LAST', 'customer_name', 'transaction_id',
      'synthetic-unsupported-attribution', 'synthetic-private-key-name']) {
      expect(JSON.stringify(projection)).not.toContain(excluded)
      expect(sanitized).not.toContain(excluded)
    }
    expect(sanitized).not.toContain(at)
    expect(sanitized).not.toContain('reattempt')
  })

  it('rejects invalid or oversized timestamps and bounds the event window', () => {
    const projection = projectShipment({ timeline: [
      { event: 'ndr', at: '2026-02-30T00:00:00Z' },
      { event: 'ndr', at: '2026-12-23T00:00:00' },
      { event: 'a'.repeat(500), at: 'a'.repeat(500) },
      ...Array.from({ length: 70 }, () => ({ event: 'ndr', at })),
    ] })!
    expect(projection.timeline).toMatchObject({ count: 73, truncated: true })
    expect(projection.timeline.entries).toHaveLength(32)
    expect(projection.timeline.entries.slice(0, 3).map((entry) => entry.at.state)).toEqual(['invalid','invalid','invalid'])
    expect(projection.timeline.entries[2].event).toEqual({ type: 'string', state: 'unsupported' })
  })

  it('withholds a shipment projection when identity is absent or different', () => {
    expect(projectShipment({ awb: undefined })).toBeNull()
    expect(projectShipment({ awb: 'foreign-synthetic-shipment', next_attempt: null })).toBeNull()
  })

  it('withholds otherwise valid fields that exactly match private binding values', () => {
    const parsed = responseSchemas.shipment.parse({ ...shipment, awb: date,
      next_attempt: { date, slot: 'morning' }, timeline: [{ event: 'ndr', at }] })
    const projection = projectShipmentEvidence(parsed, date, 'ndr')!
    expect(projection.appointment).toEqual({ state: 'withheld' })
    expect(projection.timeline.entries[0].event).toEqual({ state: 'withheld', type: 'string' })
    expect(JSON.stringify(projection)).not.toContain(date)
  })
})

describe('B01 bounded filtered NDR projection', () => {
  it('retains an exact recognized reason only in private evidence', () => {
    const projected = projectNdr()
    expect(projected).toMatchObject({ version: 1, exactOpenMatch: true, eventIdentityPresent: true,
      terminalPage: true, duplicateEventIds: 0, conflictingEventIds: 0, reason: { state: 'retained', code: reason } })
    expect(publicNdrEvidence(projected)).toMatchObject({ reasonState: 'retained', publicReasonClassification: null })
    for (const absent of [reason, event.ndr_id, awb, credential]) expect(JSON.stringify(publicNdrEvidence(projected))).not.toContain(absent)
  })

  it('distinguishes a missing reason and leaves unexpected types to the native parser', () => {
    expect(projectNdr([{ ...event, reason_code: undefined }]).reason).toEqual({ state: 'missing' })
    for (const reason_code of [123, null, { value: reason }]) {
      expect(responseSchemas.ndr.safeParse({ data: [{ ...event, reason_code }], next_page: null }).success).toBe(false)
    }
    expect(responseSchemas.ndr.safeParse({ data: [{ ...event, ndr_id: '' }], next_page: null }).success).toBe(false)
  })

  it('withholds free-form and unknown reason codes even in private storage', () => {
    for (const code of ['SYNTHETIC_UNKNOWN', 'Jane Example', 'a'.repeat(256), credential, awb]) {
      const projected = projectNdr([{ ...event, reason_code: code }])
      expect(projected.reason).toEqual({ state: 'unsupported' })
      expect(JSON.stringify(projected)).not.toContain(code)
    }
    expect(projectNdrEvidence(responseSchemas.ndr.parse({ data: [event], next_page: null }), awb, reason).reason)
      .toEqual({ state: 'unsupported' })
  })

  it('separates duplicates from conflicting repeats without retaining foreign row details', () => {
    const duplicate = projectNdr([event, event])
    expect(duplicate).toMatchObject({ exactOpenMatch: false, duplicateEventIds: 1, conflictingEventIds: 0, reason: { state: 'withheld' } })
    const conflicting = projectNdr([event, { ...event, awb: 'foreign-awb' }, { ...event, reason_code: 'ADDRESS_ISSUE' }])
    expect(conflicting).toMatchObject({ exactOpenMatch: false, duplicateEventIds: 2, conflictingEventIds: 1, reason: { state: 'withheld' } })
    expect(JSON.stringify(conflicting)).not.toMatch(/foreign-awb|ADDRESS_ISSUE/)
    expect(projectNdr([event, { ...event, ndr_id: 'distinct-id' }])).toMatchObject({
      exactOpenMatch: false, matchingShipment: 2, duplicateEventIds: 0, conflictingEventIds: 0,
    })
  })

  it('withholds reason for incomplete, empty or cross-shipment pages', () => {
    expect(projectNdr([event], 2)).toMatchObject({ exactOpenMatch: false, terminalPage: false, reason: { state: 'withheld' } })
    expect(projectNdr([])).toMatchObject({ exactOpenMatch: false, terminalPage: true, eventIdentityPresent: false })
    expect(projectNdr([{ ...event, awb: 'foreign-awb' }])).toMatchObject({
      exactOpenMatch: false, matchingShipment: 0, reason: { state: 'withheld' },
    })
  })
})
