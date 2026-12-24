// Signed grants are created by the trusted server-side operator authentication boundary.
// No customer/evaluator route receives this key or accepts these grants.
export type OperatorGrant = { tenant: string; actor: string; expiresAt: number; signature: string }

export function operatorGrantMessage(grant: Omit<OperatorGrant, 'signature'>) {
  return JSON.stringify(['relay:observed-resolution:v1', grant.tenant, grant.actor, grant.expiresAt])
}

function bytes(hex: string) {
  return Uint8Array.from(hex.match(/../g) ?? [], (part) => Number.parseInt(part, 16))
}

export async function authorizedOperator(secret: string | undefined, tenant: string | undefined, grant: OperatorGrant) {
  if (!secret || !/^[0-9a-f]{64}$/i.test(secret) || !tenant || !grant || grant.tenant !== tenant ||
      typeof grant.actor !== 'string' || !/^[A-Za-z0-9._@-]{1,128}$/.test(grant.actor) ||
      !Number.isSafeInteger(grant.expiresAt) || grant.expiresAt <= Date.now() || grant.expiresAt > Date.now() + 300_000 ||
      typeof grant.signature !== 'string' || !/^[0-9a-f]{64}$/i.test(grant.signature)) return false
  const key = await crypto.subtle.importKey('raw', bytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  return crypto.subtle.verify('HMAC', key, bytes(grant.signature), new TextEncoder().encode(operatorGrantMessage(grant)))
}
