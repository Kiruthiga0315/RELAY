import { z } from 'zod'
import { locales, turnInput } from '../conversation/contracts'

export const cookieName = '__Host-relay-customer'
export const localeRequest = z.strictObject({ locale: z.enum(locales) })
export const acknowledge = z.strictObject({ ids: z.array(z.uuid()).max(32) })
export const customerTurn = z.strictObject({
  messageId: z.uuid(),
  expectedRevision: z.number().int().nonnegative(),
  replyTo: z.uuid().optional(),
  input: turnInput,
}).refine(({ input, replyTo }) =>
  (input.kind !== 'text' || (!!input.text.trim() && !/\p{Surrogate}/u.test(input.text))) &&
  (input.kind !== 'choice' || !['confirm', 'reject'].includes(input.value) || !!replyTo),
)
export type CustomerTurn = z.infer<typeof customerTurn>
