import { NativeVerification as Worker } from '../../verification/native-worker'
import { tmsOrigin } from '../../worker/tms/contracts'
import type { LiveManifest, Operation } from '../../verification/manifest'
export { default } from '../../verification/native-worker'

// This entry can exercise live authorization without a provider network path.
Object.defineProperty(globalThis, 'fetch', {
  value: () => Promise.reject(new Error('Provider egress disabled in the activation fixture')),
})

export class NativeVerification extends Worker {
  protected override liveBoundary = (manifest: LiveManifest, operation: Operation['id'], digest: string) => {
    const boundary = this.fixtureBoundary(manifest, operation, digest)
    const respond = boundary.fetch
    if (!respond) return boundary
    const scenario = this.env.FIXTURE_CASES?.[digest]
    if (scenario === 'projection-write-failure' && operation === 'B01') {
      boundary.hooks = { ...boundary.hooks, beforeProjectionWrite: () => { throw new Error('Synthetic projection write failure') } }
    }
    return { ...boundary, fetch: (outbound: Request) => {
      const expected = operation === 'A01' ? `/v1/shipments/${manifest.awb}` :
        `/v1/ndr?status=open&page=1&per_page=50&awb=${manifest.awb}`
      if (operation === 'C01' || outbound.url !== tmsOrigin + expected || outbound.method !== 'GET' ||
          outbound.body !== null || outbound.redirect !== 'manual' || outbound.headers.get('Accept') !== 'application/json' ||
          outbound.headers.get('Authorization') !== 'Bearer ' + this.env.LIVE_CREDENTIAL) {
        throw new Error('Activation fixture received a request outside the approved wire shape')
      }
      if (scenario && ['bounded-evidence', 'invalid-reason-evidence', 'missing-shipment-identity',
        'ambiguous-ndr-evidence', 'projection-write-failure'].includes(scenario)) {
        return respond(outbound).then((response) => {
          if (!response.ok) return response
          return operation === 'A01' ? Response.json({
            awb: scenario === 'missing-shipment-identity' ? undefined : manifest.awb,
            status: 'NDR', opted_out: false, payment_mode: 'COD',
            next_attempt: { date: '2026-12-24', slot: 'afternoon', note: 'private-fixture-appointment-note' },
            timeline: [
              { event: 'ndr', at: '2026-12-23T14:25:00.000Z', idempotency_key: 'private-fixture-attribution' },
              { event: 'reattempt', address: 'private-fixture-address' },
            ],
          }) : Response.json({
            data: [{ awb: manifest.awb, ndr_id: 'private-fixture-event-id',
              reason_code: scenario === 'invalid-reason-evidence' ? { code: 'CUSTOMER_NOT_REACHABLE' } : 'CUSTOMER_NOT_REACHABLE',
              name: 'private-fixture-customer' },
            ...(scenario === 'ambiguous-ndr-evidence' ? [
              { awb: 'synthetic-foreign-shipment', ndr_id: 'private-fixture-event-id', reason_code: 'ADDRESS_ISSUE' },
            ] : [])], next_page: null,
          })
        })
      }
      return respond(outbound)
    } }
  }
}
