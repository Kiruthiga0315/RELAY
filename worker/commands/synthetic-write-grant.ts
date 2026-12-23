import { z } from 'zod'
import { prepareMutation, tmsOrigin } from '../tms/contracts'

const digest = z.string().regex(/^[a-f0-9]{64}$/u)
const time = z.number().int().positive().max(8_640_000_000_000_000)
export const syntheticWriteGrant = z.strictObject({
  purpose: z.literal('relay-synthetic-reattempt-v1'),
  authorizationId: z.uuid(),
  audience: digest,
  tenant: digest,
  credentialFingerprint: digest,
  awb: z.string().regex(/^fixture-reattempt-[a-z0-9-]{1,48}$/u),
  origin: z.literal(tmsOrigin),
  date: z.iso.date(),
  slot: z.enum(['morning', 'afternoon', 'evening']),
  commandId: z.uuid(),
  idempotencyKey: z.uuid(),
  bodyHash: digest,
  bodyBytes: z.number().int().positive().max(1024),
  issuedAt: time,
  expiresAt: time,
  maxStarts: z.literal(8),
}).refine((grant) => grant.expiresAt > grant.issuedAt && grant.expiresAt - grant.issuedAt <= 15 * 60_000)

export type SyntheticWriteGrant = z.infer<typeof syntheticWriteGrant>

export async function writeDigest(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function approvedReattempt(grant: Pick<SyntheticWriteGrant, 'awb' | 'date' | 'slot' | 'issuedAt'>) {
  return prepareMutation({ kind: 'reattempt', awb: grant.awb,
    body: { date: grant.date, slot: grant.slot, note: 'Customer-confirmed delivery request' } }, grant.issuedAt)
}
