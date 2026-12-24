import { describe, expect, it } from 'vitest'
import { openEvaluatorHandle, sealEvaluatorHandle } from '../../worker/evaluator/handle'
import { encryptCredential } from '../../worker/tenant/credentials'

const key = '1'.repeat(64)
const binding = { tenant: '2'.repeat(64), id: '0869afac-e6d1-4914-8fb2-9027252d6051' }

describe('evaluator transport boundaries', () => {
  it('uses a randomized opaque handle and authenticates its routing data', async () => {
    const first = await sealEvaluatorHandle(key, binding)
    expect(first).not.toContain(binding.tenant)
    expect(first).not.toContain(binding.id)
    expect(await sealEvaluatorHandle(key, binding)).not.toBe(first)
    expect(await openEvaluatorHandle(key, first)).toEqual(binding)
    expect(await openEvaluatorHandle('3'.repeat(64), first)).toBeNull()
    expect(await openEvaluatorHandle(key, first.slice(0, -1) + (first.endsWith('0') ? '1' : '0'))).toBeNull()
  })

  it.each(['', 'v2.' + 'a'.repeat(350), binding.id, 'v1.' + 'a'.repeat(420), 'v1.bad.payload'])(
    'rejects malformed or unrelated routing input %j', async (handle) => {
      expect(await openEvaluatorHandle(key, handle)).toBeNull()
    },
  )

  it('does not accept sealed data from the different credential context', async () => {
    const envelope = await encryptCredential(key, binding.tenant, JSON.stringify(binding))
    expect(await openEvaluatorHandle(key, `v1.${envelope.nonce}.${envelope.ciphertext}`)).toBeNull()
  })
})
