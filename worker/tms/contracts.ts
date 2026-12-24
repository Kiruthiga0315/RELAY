import { z } from 'zod'

export const tmsOrigin = 'https://d2fx6o52qv8n2b.cloudfront.net'
export const pageSize = 50
const shipmentPath = '/v1/shipments'

export const tmsEndpoints = {
  reads: { ndr: '/v1/ndr', shipment: shipmentPath, pincode: '/v1/pincodes' },
  mutations: {
    reattempt: 'reattempt',
    address: 'address',
    paymentMode: 'payment-mode',
    rto: 'rto',
    optOut: 'opt-out',
  },
  reserved: { provisionTenant: '/v1/sandbox/tenants', seedNdr: '/v1/sandbox/ndr', webhook: '/v1/webhooks' },
} as const

const wellFormed = (value: string) => !/[\uD800-\uDFFF]/u.test(value)
const safeSegment = z.string().min(1).max(256).refine((value) =>
  wellFormed(value) && !!value.trim() && value !== '.' && value !== '..' &&
  !/[/%\\]/u.test(value) && !Array.from(value).some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127),
)
export const pin = z.string().regex(/^[0-9]{6}$/)
const page = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
const ndrQueryFields = { status: z.enum(['open', 'closed']), page: page.optional(), awb: safeSegment.optional() }
const ndrQuery = z.strictObject(ndrQueryFields)
export const readRequest = z.discriminatedUnion('operation', [
  ndrQuery.extend({ operation: z.literal('ndr') }),
  z.strictObject({ operation: z.literal('shipment'), awb: safeSegment }),
  z.strictObject({ operation: z.literal('pincode'), pincode: pin }),
])
export type ReadRequest = z.infer<typeof readRequest>
export const scanQuery = z.strictObject({ ...ndrQueryFields, maxPages: z.number().int().min(1).max(100).optional() })

export function readUrl(request: ReadRequest) {
  const path = request.operation === 'ndr' ? tmsEndpoints.reads.ndr
    : request.operation === 'shipment' ? `${shipmentPath}/${encodeURIComponent(request.awb)}`
      : `${tmsEndpoints.reads.pincode}/${encodeURIComponent(request.pincode)}`
  const url = new URL(path, tmsOrigin)
  if (request.operation === 'ndr') {
    url.searchParams.set('status', request.status)
    url.searchParams.set('page', String(request.page ?? 1))
    url.searchParams.set('per_page', String(pageSize))
    if (request.awb !== undefined) url.searchParams.set('awb', request.awb)
  }
  return url
}

export const responseSchemas = {
  ndr: z.object({
    data: z.array(z.object({
      ndr_id: z.string().min(1).max(256),
      awb: safeSegment,
      reason_code: z.string().min(1).max(256).optional(),
    })).max(pageSize),
    next_page: page.nullable(),
  }),
  shipment: z.object({
    awb: safeSegment.optional(),
    status: z.string().min(1).max(256).refine((status) => !!status.trim()),
    timeline: z.array(z.record(z.string(), z.unknown())),
    opted_out: z.boolean().optional(),
    next_attempt: z.unknown().optional(),
    address: z.unknown().optional(),
    payment_mode: z.unknown().transform((value): 'cod' | 'prepaid' | undefined => {
      if (typeof value !== 'string') return undefined
      const canonical = value.toLowerCase()
      return canonical === 'cod' || canonical === 'prepaid' ? canonical : undefined
    }).optional(),
  }),
  pincode: z.object({ valid: z.boolean(), serviceable: z.boolean() })
    .refine(({ valid, serviceable }) => valid || !serviceable),
}
export type ReadResponses = { [K in keyof typeof responseSchemas]: z.infer<typeof responseSchemas[K]> }

const text = z.string().min(1).max(2048).refine((value) => !!value.trim() && wellFormed(value))
const localDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
})

const mutationSchemas = {
  reattempt: z.strictObject({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    slot: z.enum(['morning', 'afternoon', 'evening']),
    note: z.string().max(2048).refine((value) => wellFormed(value)),
  }),
  address: z.strictObject({ line1: text, landmark: text, city: text, pincode: pin }),
  paymentMode: z.strictObject({ mode: z.literal('prepaid') }),
  rto: z.strictObject({ reason: text }),
  optOut: z.strictObject({}),
}

const mutationRequest = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('reattempt'), awb: safeSegment, body: mutationSchemas.reattempt }),
  z.strictObject({ kind: z.literal('address'), awb: safeSegment, body: mutationSchemas.address }),
  z.strictObject({ kind: z.literal('paymentMode'), awb: safeSegment, body: mutationSchemas.paymentMode }),
  z.strictObject({ kind: z.literal('rto'), awb: safeSegment, body: mutationSchemas.rto }),
  z.strictObject({ kind: z.literal('optOut'), awb: safeSegment, body: mutationSchemas.optOut }),
])
export type PreparedMutation = Readonly<{
  kind: keyof typeof mutationSchemas
  awb: string
  method: 'POST'
  path: string
  body: string
  contentType: 'application/json'
}>

export function allowedDate(date: string, now: number) {
  if (!Number.isFinite(now) || Math.abs(now) > 8.64e15) return false
  const parts = localDate.formatToParts(now)
  const part = (name: 'year' | 'month' | 'day') => parts.find(({ type }) => type === name)?.value
  const today = Date.parse(`${part('year')}-${part('month')}-${part('day')}T00:00:00Z`)
  const parsed = new Date(`${date}T00:00:00Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date &&
    parsed.getTime() >= today && parsed.getTime() <= today + 3 * 86_400_000 && parsed.getUTCDay() !== 0
}

export type MutationInput = z.input<typeof mutationRequest>

export function prepareMutation(input: MutationInput, now = Date.now()):
  { ok: true; value: PreparedMutation } | { ok: false; code: 'INVALID_REQUEST'; dispatch: 'not_dispatched' } {
  const parsed = mutationRequest.safeParse(input)
  if (!parsed.success || (parsed.data.kind === 'reattempt' && !allowedDate(parsed.data.body.date, now))) {
    return { ok: false, code: 'INVALID_REQUEST', dispatch: 'not_dispatched' }
  }
  const { kind, awb, body } = parsed.data
  return { ok: true, value: {
    kind, awb, method: 'POST', path: `${shipmentPath}/${encodeURIComponent(awb)}/${tmsEndpoints.mutations[kind]}`,
    body: JSON.stringify(body), contentType: 'application/json',
  } }
}

export type MutationObservation =
  | { kind: 'not_dispatched' }
  | { kind: 'deferred'; retryAt: number }
  | { kind: 'transport_lost'; reason: 'timeout' | 'network' }
  | { kind: 'response'; status: number }

// Classification only. No Phase 01D code may dispatch or replay a write.
export function classifyMutation(observation: MutationObservation) {
  if (observation.kind === 'not_dispatched' || observation.kind === 'deferred') return observation
  if (observation.kind === 'transport_lost' || observation.status < 200 || observation.status >= 300) {
    return { kind: 'write_uncertain' as const }
  }
  return { kind: 'response_unverified' as const, status: observation.status }
}
