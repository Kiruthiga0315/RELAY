import { z } from 'zod'
import { decryptCredential, encryptCredential } from '../tenant/credentials'

const identity = z.strictObject({
  tenant: z.string().regex(/^[0-9a-f]{64}$/u), id: z.uuid(), session: z.uuid(), expiresAt: z.number().int().positive(),
})
const context = 'relay:customer-route'
const purpose = 'relay:customer-session:v1'
export type CustomerAuthorization = z.infer<typeof identity>

export async function sealCustomerAuthorization(secret: string | undefined, value: CustomerAuthorization) {
  const envelope = await encryptCredential(secret, context, JSON.stringify(identity.parse(value)), purpose)
  return `c1.${envelope.nonce}.${envelope.ciphertext}`
}

export async function openCustomerAuthorization(secret: string | undefined, cookie: string, now = Date.now()) {
  const match = /^c1\.([0-9a-f]{24})\.([0-9a-f]{300,500})$/u.exec(cookie)
  if (!match || match[2].length % 2 !== 0) return null
  try {
    const body = await decryptCredential(secret, context, { version: 1, nonce: match[1], ciphertext: match[2] }, purpose)
    const parsed = identity.safeParse(JSON.parse(body))
    return parsed.success && parsed.data.expiresAt > now ? parsed.data : null
  } catch { return null }
}
