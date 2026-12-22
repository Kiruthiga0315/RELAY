import { readRequest, responseSchemas, scanQuery, type ReadRequest, type ReadResponses } from './contracts'
import { failure, type ReadOperation, type TmsFailure, type TmsResult } from './errors'
import { createReadTransport, type ReadOptions, type TransportDependencies } from './transport'
import type { z } from 'zod'

type NdrEvent = ReadResponses['ndr']['data'][number]
type NdrScan = ({ conflicts?: string[] }) & (
  | { complete: true; events: NdrEvent[]; nextPage: null }
  | { complete: false; events: NdrEvent[]; nextPage: number | null; error?: TmsFailure })

export function createTmsClient(dependencies: TransportDependencies) {
  const transport = createReadTransport(dependencies)
  async function read<K extends ReadOperation>(
    operation: K, input: ReadRequest, schema: z.ZodType<ReadResponses[K]>, options?: ReadOptions,
  ): Promise<TmsResult<ReadResponses[K]>> {
    const parsed = readRequest.safeParse(input)
    if (!parsed.success || parsed.data.operation !== operation) return failure(operation, 'INVALID_REQUEST')
    const result = await transport.get(parsed.data, options)
    if (!result.ok) return result
    const data = schema.safeParse(result.value)
    if (!data.success) return failure(operation, 'INVALID_RESPONSE', { dispatch: 'response_received' })
    return { ok: true, value: data.data }
  }

  function listNdrPage(query: Omit<Extract<ReadRequest, { operation: 'ndr' }>, 'operation'>, options?: ReadOptions) {
    return read('ndr', { ...query, operation: 'ndr' }, responseSchemas.ndr, options)
  }

  async function getShipment(awb: string, options?: ReadOptions) {
    const result = await read('shipment', { operation: 'shipment', awb }, responseSchemas.shipment, options)
    if (result.ok && result.value.awb !== undefined && result.value.awb !== awb) {
      return failure('shipment', 'INVALID_RESPONSE', { dispatch: 'response_received' })
    }
    return result
  }

  function getPincodeServiceability(pincode: string, options?: ReadOptions) {
    return read('pincode', { operation: 'pincode', pincode }, responseSchemas.pincode, options)
  }

  async function listAllNdr(input: z.input<typeof scanQuery>, options: ReadOptions = {}): Promise<NdrScan> {
    const parsed = scanQuery.safeParse(input)
    if (!parsed.success) return { complete: false, events: [], nextPage: null, error: failure('ndr', 'INVALID_REQUEST') }
    const { maxPages = 50, page = 1, ...query } = parsed.data
    const deadline = transport.deadline(options)
    const events = new Map<string, NdrEvent>()
    const conflicts = new Set<string>()
    const seen = () => conflicts.size ? { conflicts: [...conflicts] } : {}
    const visited = new Set<number>()
    let next = page
    for (let count = 0; count < maxPages; count++) {
      visited.add(next)
      const result = await listNdrPage({ ...query, page: next }, { ...options, deadline })
      if (!result.ok) return { complete: false, events: [...events.values()], ...seen(), nextPage: next, error: result }
      for (const event of result.value.data) {
        const prior = events.get(event.ndr_id)
        if (!prior) events.set(event.ndr_id, event)
        else if (prior.awb !== event.awb || prior.reason_code !== event.reason_code) {
          conflicts.add(prior.awb)
          conflicts.add(event.awb)
        }
      }
      const continuation = result.value.next_page
      if (continuation === null) return { complete: true, events: [...events.values()], ...seen(), nextPage: null }
      if (visited.has(continuation)) return {
        complete: false, events: [...events.values()], ...seen(), nextPage: null,
        error: failure('ndr', 'PAGINATION_CYCLE', { dispatch: 'response_received' }),
      }
      next = continuation
    }
    return { complete: false, events: [...events.values()], ...seen(), nextPage: next }
  }

  return { listNdrPage, getShipment, getPincodeServiceability, listAllNdr }
}
