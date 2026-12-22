const encoder = new TextEncoder()

export type CredentialEnvelope = {
  version: 1
  nonce: string
  ciphertext: string
}

function toHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function fromHex(hex: string) {
  const bytes = new Uint8Array(hex.length / 2)
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16)
  }
  return bytes
}

export function isCredentialEnvelope(envelope: CredentialEnvelope) {
  return envelope.version === 1 && /^[0-9a-f]{24}$/.test(envelope.nonce) &&
    /^(?:[0-9a-f]{2}){16,}$/.test(envelope.ciphertext)
}

function keyBytes(secret: string | undefined) {
  if (!secret || !/^[0-9a-f]{64}$/i.test(secret)) throw new Error('Invalid tenant key configuration')
  return fromHex(secret)
}

function additionalData(tenant: string, purpose: string) {
  return encoder.encode(JSON.stringify([purpose, tenant]))
}

export async function tenantIdentity(secret: string | undefined, credential: string) {
  if (!credential.trim()) throw new Error('Missing tenant credential')
  const key = await crypto.subtle.importKey('raw', keyBytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(JSON.stringify(['relay:tenant:v1', credential])))
  return toHex(new Uint8Array(signature))
}

export async function encryptCredential(secret: string | undefined, tenant: string, credential: string, purpose = 'relay:tms-credential:v1'): Promise<CredentialEnvelope> {
  const key = await crypto.subtle.importKey('raw', keyBytes(secret), 'AES-GCM', false, ['encrypt'])
  const nonce = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, additionalData: additionalData(tenant, purpose) },
    key,
    encoder.encode(credential),
  )
  return { version: 1, nonce: toHex(nonce), ciphertext: toHex(new Uint8Array(ciphertext)) }
}

export async function decryptCredential(secret: string | undefined, tenant: string, envelope: CredentialEnvelope, purpose = 'relay:tms-credential:v1') {
  const key = await crypto.subtle.importKey('raw', keyBytes(secret), 'AES-GCM', false, ['decrypt'])
  try {
    if (!isCredentialEnvelope(envelope)) throw new Error('Invalid envelope')
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromHex(envelope.nonce), additionalData: additionalData(tenant, purpose) },
      key,
      fromHex(envelope.ciphertext),
    )
    return new TextDecoder().decode(plaintext)
  } catch {
    throw new Error('Credential authentication failed')
  }
}
