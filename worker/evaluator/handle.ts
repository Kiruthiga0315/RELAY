import { z } from 'zod'
import { decryptCredential, encryptCredential } from '../tenant/credentials'

const binding = z.strictObject({ tenant: z.string().regex(/^[0-9a-f]{64}$/u), id: z.uuid() })
type Binding = z.infer<typeof binding>
const context = 'relay:evaluator-route'
const purpose = 'relay:evaluator-handle:v1'
const shape = /^v1\.([0-9a-f]{24})\.([0-9a-f]{200,320})$/u

export async function sealEvaluatorHandle(secret: string | undefined, route: Binding) {
  const payload = binding.parse(route)
  const { nonce, ciphertext } = await encryptCredential(secret, context, JSON.stringify(payload), purpose)
  return `v1.${nonce}.${ciphertext}`
}

export async function openEvaluatorHandle(secret: string | undefined, handle: string): Promise<Binding | null> {
  const match = shape.exec(handle)
  if (!match || match[2].length % 2 !== 0) return null
  try {
    const plaintext = await decryptCredential(secret, context, { version: 1, nonce: match[1], ciphertext: match[2] }, purpose)
    const parsed = binding.safeParse(JSON.parse(plaintext))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}
