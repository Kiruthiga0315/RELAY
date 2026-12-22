import { z } from 'zod'
import { allowedDate, type PreparedMutation, type ReadResponses } from '../tms/contracts'

export const workflows = [
  'NEW', 'CONTACTED', 'COLLECTING', 'AWAITING_CONFIRMATION', 'COMMITTING',
  'VERIFIED_RESOLVED', 'NEEDS_HUMAN', 'WRITE_UNCERTAIN', 'CLOSED_NO_REPLY',
  'CLOSED_REFUSAL', 'CLOSED_ABUSE', 'HUMAN_OWNED',
] as const

export type Workflow = typeof workflows[number]
const transitions: Partial<Record<Workflow, readonly Workflow[]>> = {
  NEW: ['CONTACTED', 'COLLECTING', 'NEEDS_HUMAN'],
  CONTACTED: ['COLLECTING', 'CLOSED_NO_REPLY', 'CLOSED_ABUSE', 'NEEDS_HUMAN'],
  COLLECTING: ['CLOSED_NO_REPLY', 'CLOSED_ABUSE', 'NEEDS_HUMAN'],
  AWAITING_CONFIRMATION: ['COLLECTING', 'CLOSED_NO_REPLY', 'CLOSED_ABUSE', 'NEEDS_HUMAN'],
}
export function canTransition(from: Workflow, to: Workflow) {
  return transitions[from]?.includes(to) === true
}

const appointment = z.object({ date: z.iso.date(), slot: z.enum(['morning', 'afternoon', 'evening']) })
const addressField = z.string().regex(/\S/)
const address = z.object({ line1: addressField, landmark: addressField, city: addressField, pincode: z.string().regex(/^[0-9]{6}$/) })
const eventId = z.string().min(1).max(256)

export function effectMatches(request: PreparedMutation, shipment: ReadResponses['shipment']) {
  if (shipment.awb !== request.awb) return false
  const body = JSON.parse(request.body)
  switch (request.kind) {
    case 'reattempt': {
      const next = appointment.safeParse(shipment.next_attempt)
      return shipment.status === 'REATTEMPT_SCHEDULED' && next.success &&
        next.data.date === body.date && next.data.slot === body.slot
    }
    case 'address': {
      const actual = address.safeParse(shipment.address)
      return actual.success && actual.data.line1 === body.line1 && actual.data.landmark === body.landmark &&
        actual.data.city === body.city && actual.data.pincode === body.pincode
    }
    case 'paymentMode': return shipment.payment_mode === 'prepaid'
    case 'rto': return shipment.status === 'RTO_CONFIRMED'
    case 'optOut': return shipment.opted_out === true
  }
}

export function eligible(request: PreparedMutation, shipment: ReadResponses['shipment'], now: number) {
  if (shipment.awb !== request.awb) return false
  if (request.kind === 'optOut') return true
  if (shipment.status !== 'NDR' || shipment.opted_out !== false) return false
  if (request.kind === 'paymentMode') return shipment.payment_mode === 'cod'
  if (request.kind === 'reattempt') return shipment.next_attempt === null && allowedDate(JSON.parse(request.body).date, now)
  return true
}

export function baseline(request: PreparedMutation, shipment: ReadResponses['shipment']) {
  const receipts = shipment.timeline.flatMap((item) => {
    const parsed = eventId.safeParse(item.id)
    return parsed.success ? [parsed.data] : []
  })
  return {
    matched: effectMatches(request, shipment),
    receipts: receipts.slice(0, 256),
    receiptsComplete: receipts.length <= 256,
    appointment: request.kind === 'optOut' ? appointment.safeParse(shipment.next_attempt).data : undefined,
  }
}

export function reconcile(request: PreparedMutation, key: string, before: ReturnType<typeof baseline>,
  after: ReadResponses['shipment'], now = Date.now()) {
  if (after.awb !== request.awb) return 'CONFLICT' as const
  if (before.appointment) {
    const next = appointment.safeParse(after.next_attempt)
    if (!next.success) return 'INSUFFICIENT' as const
    if (next.data.date !== before.appointment.date || next.data.slot !== before.appointment.slot) return 'CONFLICT' as const
  }
  const keysByReceipt = new Map<string, string>()
  let keyedReceipt = false
  for (const item of after.timeline) {
    const parsed = eventId.safeParse(item.id)
    const receiptKey = item.idempotency_key
    if (!parsed.success) {
      if (receiptKey === key) return 'INSUFFICIENT' as const
      continue
    }
    if (typeof receiptKey !== 'string' || !receiptKey) continue
    const id = parsed.data
    const previous = keysByReceipt.get(id)
    if (previous && previous !== receiptKey) return 'CONFLICT' as const
    keysByReceipt.set(id, receiptKey)
    if (receiptKey === key) keyedReceipt = true
  }

  if (effectMatches(request, after)) {
    const attributable = !before.matched && before.receiptsComplete &&
      [...keysByReceipt].some(([id, receiptKey]) => receiptKey === key && !before.receipts.includes(id))
    return attributable ? 'ATTRIBUTED' as const : 'OBSERVED' as const
  }
  if (keyedReceipt) return 'CONFLICT' as const
  if (before.matched || !before.receiptsComplete || !eligible(request, after, now)) return 'INSUFFICIENT' as const

  switch (request.kind) {
    case 'reattempt':
      return after.next_attempt === null ? 'ABSENT' as const : 'INSUFFICIENT' as const
    case 'address':
      return address.safeParse(after.address).success ? 'ABSENT' as const : 'INSUFFICIENT' as const
    case 'optOut':
      return after.opted_out === false ? 'ABSENT' as const : 'INSUFFICIENT' as const
    case 'paymentMode':
    case 'rto':
      return 'ABSENT' as const
  }
}
