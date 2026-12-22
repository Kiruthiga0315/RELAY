import { tmsOrigin, type ReadResponses } from '../../worker/tms/contracts'

export const commandKey = 'synthetic-relay-runtime-command-key'
export const policyKey = 'synthetic-relay-runtime-policy-key'
export const extraKey = 'synthetic-relay-runtime-extra-key'
export const fenceKey = 'synthetic-relay-runtime-fence-key'
const decoder = new TextEncoder()

export async function fingerprint(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', decoder.encode(text))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

type Shipment = ReadResponses['shipment']
export type SyntheticEntry = { key: string; digest: string; path: string }

export async function syntheticCommands(storage: DurableObjectStorage, request: Request) {
  const url = new URL(request.url)
  if (url.origin !== tmsOrigin || request.redirect !== 'manual' ||
      ![commandKey, policyKey, extraKey, fenceKey].some((key) => request.headers.get('Authorization') === `Bearer ${key}`)) {
    throw new Error('Synthetic request boundary rejected')
  }
  if (url.pathname === '/v1/ndr' && request.method === 'GET') {
    return Response.json({ data: [
      { ndr_id: 'conflicting-ndr', awb: 'cmd-quarantined' },
      { ndr_id: 'conflicting-ndr', awb: 'cmd-wrong-shipment' },
    ], next_page: null })
  }
  if (url.pathname.startsWith('/v1/pincodes/') && request.method === 'GET') {
    return Response.json({ valid: true, serviceable: !url.pathname.endsWith('000000') })
  }
  const [, api, collection, awb, op] = url.pathname.split('/')
  if (api !== 'v1' || collection !== 'shipments' || !awb?.startsWith('cmd-')) throw new Error('Synthetic shipment unavailable')
  const state: Shipment = storage.kv.get<Shipment>(`provider:${awb}`) ??
    { awb, status: awb.includes('unknown') ? 'UNKNOWN_STATUS' : 'NDR', payment_mode: 'cod', opted_out: false, next_attempt: null, timeline: [] }
  if (request.method === 'GET' && !op) {
    if (awb.includes('read-unavailable') && state.timeline.length) return Response.json({ status: 32 })
    if (awb.includes('stop-before') && storage.kv.get<boolean>('proposal-read-complete')) {
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
    if (awb.includes('stop-before')) storage.kv.put('proposal-read-complete', true)
    const hidden = storage.kv.get<Shipment>(`hidden:${awb}`)
    if (hidden) {
      storage.kv.delete(`hidden:${awb}`)
      return Response.json(hidden)
    }
    return Response.json(state)
  }
  const key = request.headers.get('Idempotency-Key')
  if (request.method !== 'POST' || request.headers.get('Content-Type') !== 'application/json' || !key) {
    throw new Error('Synthetic mutation header rejected')
  }
  const body = await request.text()
  const digest = await fingerprint(body)
  const prior = storage.kv.get<SyntheticEntry[]>(`history:${awb}`) ?? []
  storage.kv.put(`history:${awb}`, [...prior, { key, digest, path: url.pathname }])
  const seen = prior.find((entry) => entry.key === key)
  if (seen && (seen.digest !== digest || seen.path !== url.pathname)) return new Response(null, { status: 409 })
  if (state.timeline.some((item) => item.idempotency_key === key)) return new Response(null, { status: 200 })
  if (awb.includes('replay') && prior.length === 0) return new Response(null, { status: 503 })

  const payload = JSON.parse(body)
  const from = { ...state, timeline: [...state.timeline] }
  switch (op) {
    case 'reattempt':
      state.status = 'REATTEMPT_SCHEDULED'
      state.next_attempt = { date: payload.date, slot: payload.slot }
      break
    case 'address': state.address = payload; break
    case 'payment-mode': state.payment_mode = 'prepaid'; break
    case 'rto': state.status = 'RTO_CONFIRMED'; break
    case 'opt-out': state.opted_out = true; break
    default: throw new Error('Synthetic operation rejected')
  }
  state.timeline.push({ id: crypto.randomUUID(), idempotency_key: key })
  storage.kv.put(`provider:${awb}`, state)
  if (awb.includes('lost')) {
    storage.kv.put(`hidden:${awb}`, from)
    throw new Error('Synthetic response lost after execution')
  }
  if (awb.includes('timeout') || awb.includes('abrupt')) {
    await new Promise((resolve) => setTimeout(resolve, 2300))
    return new Response(null, { status: 200 })
  }
  if ((awb.includes('during') || awb.includes('fenced')) && op !== 'opt-out') {
    await new Promise((resolve) => setTimeout(resolve, 450))
    return new Response(null, { status: 500 })
  }
  return new Response(null, { status: 200 })
}

export function nextDate() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts()
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value
  const today = new Date(`${value('year')}-${value('month')}-${value('day')}T00:00:00Z`)
  if (today.getUTCDay() === 0) today.setUTCDate(today.getUTCDate() + 1)
  return today.toISOString().slice(0, 10)
}
