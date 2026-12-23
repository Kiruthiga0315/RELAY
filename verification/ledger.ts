import { current, type VerificationManifest as Manifest, type Operation } from './manifest'
import { publicNdrEvidence, publicShipmentEvidence, type NdrEvidence, type ShipmentEvidence } from './evidence'

type ShipmentObservation = { status: 'NDR' | 'OTHER'; shipmentMatches: boolean; optedOut: boolean | null;
  paymentMode: 'cod' | 'prepaid' | null; nextAttemptPresent: boolean; timelineCount: number }
type NdrObservation = { records: number; matchingShipment: number; duplicateEventIds: number;
  continuation: boolean; reasonCodePresent: boolean }
export type ReadObservation =
  | { operation: 'A01'; summary: ShipmentObservation; projection: ShipmentEvidence | null }
  | { operation: 'B01'; summary: NdrObservation; projection: NdrEvidence }

const observationKey = (manifest: Manifest, id: Operation['id']) => `live-observation:${manifest.authorizationId}:${id}`
const projectionKey = (manifest: Manifest, id: Operation['id']) => `live-projection-v1:${manifest.authorizationId}:${id}`

export function verificationLedger(storage: DurableObjectStorage) {
  const sql = storage.sql
  sql.exec(`
    CREATE TABLE IF NOT EXISTS verification_authorizations (id TEXT PRIMARY KEY, digest TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS verification_steps (
      authorization TEXT NOT NULL, op TEXT NOT NULL, state TEXT NOT NULL, code TEXT, PRIMARY KEY (authorization, op)
    );
    CREATE TABLE IF NOT EXISTS verification_starts (
      id INTEGER PRIMARY KEY, authorization TEXT NOT NULL, op TEXT NOT NULL, ordinal INTEGER NOT NULL,
      consumed_at INTEGER NOT NULL, invoked_at INTEGER, status INTEGER, elapsed_ms INTEGER, error TEXT,
      UNIQUE (authorization, op, ordinal)
    );
    CREATE TABLE IF NOT EXISTS tms_attempts (id INTEGER PRIMARY KEY, reserved_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS tms_attempts_by_time ON tms_attempts(reserved_at, id);
    CREATE TABLE IF NOT EXISTS tms_cooldown (id INTEGER PRIMARY KEY CHECK (id = 1), until_ms INTEGER NOT NULL);
  `)

  function bound(manifest: Manifest, digest: string) {
    return sql.exec<{ digest: string }>(
      'SELECT digest FROM verification_authorizations WHERE id=?', manifest.authorizationId,
    ).toArray()[0]?.digest === digest
  }

  function counts(manifest: Manifest, operation: Operation) {
    const id = manifest.authorizationId
    const { total, forOp } = sql.exec<{ total: number; forOp: number }>(`
      SELECT count(*) AS total, count(CASE WHEN op=? THEN 1 END) AS forOp
      FROM verification_starts WHERE authorization=?
    `, operation.id, id).one()
    return { total, forOp, remainingTotal: manifest.maxTotalStarts - total, remainingOp: operation.maxStarts - forOp }
  }

  function state(manifest: Manifest, operation: Operation['id']) {
    return sql.exec<{ state: string; code: string | null }>(
      'SELECT state,code FROM verification_steps WHERE authorization=? AND op=?', manifest.authorizationId, operation,
    ).toArray()[0]
  }

  function begin(manifest: Manifest, digest: string, operation: Operation, now: number) {
    return storage.transactionSync(() => {
      if (!current(manifest, now)) return 'AUTHORIZATION_EXPIRED'
      const id = manifest.authorizationId
      sql.exec('INSERT INTO verification_authorizations VALUES (?,?) ON CONFLICT(id) DO NOTHING', id, digest)
      if (!bound(manifest, digest)) return 'MANIFEST_CHANGED'
      const previous = state(manifest, operation.id)
      if (previous) return previous.state === 'SUCCEEDED' ? 'ALREADY_COMPLETE' : 'OPERATION_ALREADY_STARTED'
      if (operation.requires.some((op) => state(manifest, op)?.state !== 'SUCCEEDED')) return 'PREDECESSOR_REQUIRED'
      if (operation.method === 'GET' && counts(manifest, operation).remainingTotal <= 0) return 'BUDGET_EXHAUSTED'
      sql.exec('INSERT INTO verification_steps VALUES (?,?,?,NULL)', id, operation.id, 'RUNNING')
    })
  }

  function admissible(manifest: Manifest, digest: string, operation: ReadOperation, now: number) {
    if (!current(manifest, now)) return 'AUTHORIZATION_EXPIRED'
    if (!bound(manifest, digest) || state(manifest, operation.id)?.state !== 'RUNNING' ||
        operation.requires.some((op) => state(manifest, op)?.state !== 'SUCCEEDED')) return 'AUTHORIZATION_LOST'
    const remaining = counts(manifest, operation)
    if (remaining.remainingOp <= 0 || remaining.remainingTotal <= 0) return 'BUDGET_EXHAUSTED'
  }

  function consume(manifest: Manifest, digest: string, operation: ReadOperation, now: number) {
    return storage.transactionSync(() => {
      const denial = admissible(manifest, digest, operation, now)
      if (denial) return { denial } as const
      const { forOp } = counts(manifest, operation)
      const ordinal = forOp + 1
      const row = sql.exec<{ id: number }>(`
        INSERT INTO verification_starts (authorization,op,ordinal,consumed_at) VALUES (?,?,?,?) RETURNING id
      `, manifest.authorizationId, operation.id, ordinal, now).one()
      return { ...row, ordinal } as const
    })
  }

  return {
    begin, admissible, consume, bound,
    sync: () => storage.sync(),
    invoked: (id: number, now: number) => sql.exec('UPDATE verification_starts SET invoked_at=? WHERE id=?', now, id),
    response: (id: number, status: number, elapsed: number) =>
      sql.exec('UPDATE verification_starts SET status=?,elapsed_ms=? WHERE id=?', status, elapsed, id),
    failedStart: (id: number, error: string, elapsed: number) =>
      sql.exec('UPDATE verification_starts SET error=?,elapsed_ms=? WHERE id=? AND status IS NULL', error, elapsed, id),
    finish(manifest: Manifest, operation: Operation, code?: string, observation?: ReadObservation, beforeProjectionWrite?: () => void) {
      storage.transactionSync(() => {
        const changed = sql.exec<{ op: string }>(`
          UPDATE verification_steps SET state=?,code=? WHERE authorization=? AND op=? AND state='RUNNING' RETURNING op
        `, code ? 'STOPPED' : 'SUCCEEDED', code ?? null, manifest.authorizationId, operation.id).toArray()
        if (changed.length !== 1) throw new Error('Verification step is no longer running')
        if (!observation) return
        if (manifest.mode !== 'live' || observation.operation !== operation.id) throw new Error('Observation scope mismatch')
        storage.kv.put(observationKey(manifest, operation.id), observation.summary)
        if (observation.projection) {
          beforeProjectionWrite?.()
          storage.kv.put(projectionKey(manifest, operation.id), observation.projection)
        }
      })
    },
    inspect(manifest: Manifest) {
      const operations = manifest.operations.map((op) => ({
        operation: op.id, limits: counts(manifest, op), state: state(manifest, op.id) ?? null,
        template: op.id === 'A01' ? '/v1/shipments/<approved-awb>' : op.path, method: op.method, cap: op.maxStarts,
      }))
      const starts = sql.exec<{
        op: string; ordinal: number; consumedAt: number; invokedAt: number | null; status: number | null;
        elapsedMs: number | null; error: string | null
      }>(`SELECT op,ordinal,consumed_at AS consumedAt,invoked_at AS invokedAt,status,elapsed_ms AS elapsedMs,error
        FROM verification_starts WHERE authorization=? ORDER BY id`, manifest.authorizationId).toArray()
      const shipment = manifest.mode === 'live' ? storage.kv.get<ShipmentEvidence>(projectionKey(manifest, 'A01')) : undefined
      const ndr = manifest.mode === 'live' ? storage.kv.get<NdrEvidence>(projectionKey(manifest, 'B01')) : undefined
      return {
        authorization: manifest.authorizationId, operations,
        ...(manifest.mode === 'live' ? { observations: {
          A01: storage.kv.get<ShipmentObservation>(observationKey(manifest, 'A01')) ?? null,
          B01: storage.kv.get<NdrObservation>(observationKey(manifest, 'B01')) ?? null,
        } } : {}),
        ...(shipment || ndr ? { projection: {
          A01: shipment ? publicShipmentEvidence(shipment) : null,
          B01: ndr ? publicNdrEvidence(ndr) : null,
        } } : {}),
        normalization: operations.find((entry) => entry.operation === 'C01')?.state?.state === 'SUCCEEDED'
          ? { shipment: 'MATCHED_ELIGIBLE_NDR', openNdr: 'ONE_EXACT_MATCH_ON_TERMINAL_PAGE' } : null,
        starts: starts.map((entry, index) => ({ ...entry, rate: 'RESERVATION_CONSUMED',
          outcome: entry.status !== null ? 'RESPONSE_OBSERVED' : entry.invokedAt === null ? 'INVOCATION_NOT_OBSERVED' : 'RESPONSE_NOT_OBSERVED',
          laterRetryObserved: starts[index + 1]?.op === entry.op })),
      }
    },
  }
}
type ReadOperation = Extract<Operation, { method: 'GET' }>
