import { z } from 'zod'
import type { ReadResponses } from '../worker/tms/contracts'

const timelineLimit = 32
const appointmentFields = z.object({
  date: z.iso.date(),
  slot: z.enum(['morning', 'afternoon', 'evening']),
})
const timestamp = z.iso.datetime({ offset: true }).refine((value) =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/u.test(value),
)

// This is the verified synthetic fixture vocabulary. The provider PDF does
// not define an enum for returned reason codes or timeline event values.
const reasonCodes = new Set([
  'ADDRESS_ISSUE', 'COD_NOT_READY', 'CUSTOMER_NOT_REACHABLE', 'CUSTOMER_REFUSED', 'FUTURE_DELIVERY_REQUESTED',
])
const eventTypes = new Set(['ndr', 'reattempt'])

type ValueType = 'null' | 'array' | 'string' | 'number' | 'boolean' | 'object'
type TimelineField =
  | { state: 'missing' }
  | { type: ValueType; state: 'invalid' | 'unsupported' | 'withheld' }
  | { type: 'string'; state: 'retained'; value: string }
type Appointment =
  | { state: 'missing' | 'null' | 'invalid' | 'withheld' }
  | ({ state: 'validated' } & z.infer<typeof appointmentFields>)
type ReasonObservation =
  | { state: 'withheld' | 'missing' | 'unsupported' }
  | { state: 'retained'; code: string }

function appointment(value: unknown, privateValues: ReadonlySet<string>): Appointment {
  if (value === undefined) return { state: 'missing' }
  if (value === null) return { state: 'null' }
  const parsed = appointmentFields.safeParse(value)
  if (!parsed.success) return { state: 'invalid' }
  if (privateValues.has(parsed.data.date) || privateValues.has(parsed.data.slot)) return { state: 'withheld' }
  return { state: 'validated', ...parsed.data }
}

function timelineField(value: unknown, field: 'event' | 'at', privateValues: ReadonlySet<string>): TimelineField {
  if (value === undefined) return { state: 'missing' }
  if (typeof value !== 'string') {
    const kind = typeof value
    const type = value === null ? 'null' : Array.isArray(value) ? 'array' :
      kind === 'number' || kind === 'boolean' ? kind : 'object'
    return { type, state: 'invalid' }
  }
  if (field === 'event' && !eventTypes.has(value)) return { type: 'string', state: 'unsupported' }
  if (field === 'at' && (value.length > 32 || !timestamp.safeParse(value).success)) {
    return { type: 'string', state: 'invalid' }
  }
  if (privateValues.has(value)) return { type: 'string', state: 'withheld' }
  return { type: 'string', state: 'retained', value }
}

export function projectShipmentEvidence(shipment: ReadResponses['shipment'], approvedAwb: string, credential: string) {
  if (shipment.awb !== approvedAwb) return null
  const privateValues = new Set([approvedAwb, credential])
  return {
    version: 1 as const,
    shipmentMatches: true,
    status: shipment.status === 'NDR' || shipment.status === 'REATTEMPT_SCHEDULED' ? shipment.status : null,
    optedOut: shipment.opted_out ?? null,
    paymentMode: shipment.payment_mode ?? null,
    appointment: appointment(shipment.next_attempt, privateValues),
    timeline: {
      count: shipment.timeline.length,
      truncated: shipment.timeline.length > timelineLimit,
      attribution: 'undocumented' as const,
      entries: shipment.timeline.slice(0, timelineLimit).map((entry) => ({
        event: timelineField(entry.event, 'event', privateValues),
        at: timelineField(entry.at, 'at', privateValues),
      })),
    },
  }
}

export function projectNdrEvidence(page: ReadResponses['ndr'], approvedAwb: string, credential: string) {
  const seen = new Map<string, ReadResponses['ndr']['data'][number]>()
  const conflicting = new Set<string>()
  let matchingShipment = 0
  for (const entry of page.data) {
    if (entry.awb === approvedAwb) matchingShipment++
    const prior = seen.get(entry.ndr_id)
    if (!prior) seen.set(entry.ndr_id, entry)
    else if (entry.awb !== prior.awb || entry.reason_code !== prior.reason_code) conflicting.add(entry.ndr_id)
  }
  const records = page.data.length
  const terminalPage = page.next_page === null
  // The guarded request queried open NDRs. The response does not independently
  // establish a per-event status field or the meaning of an event identifier.
  const exactOpenMatch = terminalPage && records === 1 && matchingShipment === 1
  const code = exactOpenMatch ? page.data[0].reason_code : undefined
  let reason: ReasonObservation
  if (!exactOpenMatch) reason = { state: 'withheld' }
  else if (code === undefined) reason = { state: 'missing' }
  else if (reasonCodes.has(code) && code !== approvedAwb && code !== credential && code !== page.data[0].ndr_id) {
    reason = { state: 'retained', code }
  } else reason = { state: 'unsupported' }

  return {
    version: 1 as const, records, matchingShipment, terminalPage, exactOpenMatch,
    eventIdentityPresent: records > 0, duplicateEventIds: records - seen.size, conflictingEventIds: conflicting.size, reason,
  }
}

export type ShipmentEvidence = NonNullable<ReturnType<typeof projectShipmentEvidence>>
export type NdrEvidence = ReturnType<typeof projectNdrEvidence>

function publicTimelineField(field: TimelineField) {
  return 'type' in field ? { type: field.type, state: field.state } : { state: field.state }
}

export function publicShipmentEvidence(projection: ShipmentEvidence) {
  return {
    version: projection.version,
    shipmentMatches: projection.shipmentMatches,
    status: projection.status,
    optedOut: projection.optedOut,
    paymentMode: projection.paymentMode,
    appointmentState: projection.appointment.state,
    timeline: {
      count: projection.timeline.count,
      truncated: projection.timeline.truncated,
      attribution: projection.timeline.attribution,
      entries: projection.timeline.entries.map(({ event, at }) => ({
        event: publicTimelineField(event), at: publicTimelineField(at),
      })),
    },
  }
}

export function publicNdrEvidence(projection: NdrEvidence) {
  return {
    version: projection.version, records: projection.records, matchingShipment: projection.matchingShipment,
    terminalPage: projection.terminalPage, exactOpenMatch: projection.exactOpenMatch,
    eventIdentityPresent: projection.eventIdentityPresent, duplicateEventIds: projection.duplicateEventIds,
    conflictingEventIds: projection.conflictingEventIds, reasonState: projection.reason.state,
    publicReasonClassification: null,
  }
}
