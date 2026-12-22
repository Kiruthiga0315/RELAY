import { encryptCredential, tenantIdentity } from './credentials'
import type { TenantCoordinator } from './coordinator'

export interface TenantEnv {
  TENANTS?: DurableObjectNamespace<TenantCoordinator>
  TENANT_IDENTITY_KEY?: string
  TENANT_ENCRYPTION_KEY?: string
}

export async function resolveTenant(env: TenantEnv, credential: string) {
  if (!env.TENANTS) throw new Error('Tenant binding unavailable')
  if (env.TENANT_IDENTITY_KEY?.toLowerCase() === env.TENANT_ENCRYPTION_KEY?.toLowerCase()) {
    throw new Error('Invalid tenant key configuration')
  }
  const identity = await tenantIdentity(env.TENANT_IDENTITY_KEY, credential)
  const envelope = await encryptCredential(env.TENANT_ENCRYPTION_KEY, identity, credential)
  const tenant = env.TENANTS.getByName(identity)
  await tenant.bindIdentity(identity, envelope)
  return tenant
}
