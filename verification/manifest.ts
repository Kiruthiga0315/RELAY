import { z } from 'zod'

export const credentialRef = 'relay-synthetic-verification-v1'
export const syntheticCredential = 'synthetic-relay-native-verification-only'
const awb = z.string().regex(/^relay-verify-synthetic-[a-z0-9-]{1,48}$/u)
const starts = z.number().int().min(1).max(3)
const timestamp = z.number().int().min(1).max(8_640_000_000_000_000)
const operation = z.discriminatedUnion('id', [
  z.strictObject({
    id: z.literal('A01'), method: z.literal('GET'), path: z.string(),
    query: z.strictObject({}), body: z.null(), maxStarts: starts, requires: z.tuple([]),
  }),
  z.strictObject({
    id: z.literal('B01'), method: z.literal('GET'), path: z.literal('/v1/ndr'),
    query: z.strictObject({ status: z.literal('open'), page: z.literal(1), per_page: z.literal(50), awb }),
    body: z.null(), maxStarts: starts, requires: z.tuple([z.literal('A01')]),
  }),
  z.strictObject({
    id: z.literal('C01'), method: z.literal('LOCAL'), path: z.null(), query: z.strictObject({}),
    body: z.null(), maxStarts: z.literal(0), requires: z.tuple([z.literal('A01'), z.literal('B01')]),
  }),
])

export const manifestSchema = z.strictObject({
  version: z.literal(1),
  mode: z.literal('synthetic'),
  authorizationId: z.uuid().refine((value) => value === value.toLowerCase()),
  issuedAt: timestamp,
  expiresAt: timestamp,
  credentialRef: z.literal(credentialRef),
  awb,
  operations: z.array(operation).min(1).max(3),
  maxTotalStarts: z.number().int().min(1).max(6),
  attemptTimeoutMs: z.literal(2000),
  operationTimeoutMs: z.literal(6000),
  ratePolicy: z.literal('relay-default-27-per-minute'),
}).superRefine((value, ctx) => {
  const valid = value.expiresAt > value.issuedAt && value.expiresAt - value.issuedAt <= 15 * 60_000 &&
    value.operations.every((op, i) => op.id === ['A01', 'B01', 'C01'][i] &&
      (op.id !== 'A01' || op.path === '/v1/shipments/' + value.awb) &&
      (op.id !== 'B01' || op.query.awb === value.awb)) &&
    value.maxTotalStarts <= value.operations.reduce((total, op) => total + op.maxStarts, 0)
  if (!valid) ctx.addIssue({ code: 'custom', message: 'Invalid verification scope' })
})

export type Manifest = z.infer<typeof manifestSchema>
export type Operation = Manifest['operations'][number]
export type ReadOperation = Extract<Operation, { method: 'GET' }>
export const operationId = z.enum(['A01', 'B01', 'C01'])

export function current(manifest: Manifest, now: number) {
  return manifest.issuedAt <= now && now < manifest.expiresAt
}

export async function manifestDigest(manifest: Manifest) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(manifest)))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
