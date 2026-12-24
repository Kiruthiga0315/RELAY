import { z } from 'zod'

export const version = 1
export const messageLimit = 1024
export const languages = ['en', 'hi', 'hinglish', 'ta', 'mixed', 'unknown'] as const
export const scripts = ['latin', 'devanagari', 'tamil', 'mixed', 'unknown'] as const
export const intents = [
  'reschedule', 'address_correction', 'payment_interest', 'parcel_refusal', 'not_ordered',
  'opt_out', 'channel_preference', 'confirmation', 'rejection', 'correction', 'clarification',
  'abuse', 'unsupported', 'unknown',
] as const
export const addressFields = ['address', 'landmark', 'postal_code'] as const
export const placeholderKinds = ['name', 'phone', 'email', 'tracking', 'url', 'credential', ...addressFields] as const
export const channels = ['none', 'no_contact', 'no_calls', 'no_messages', 'messages_only', 'calls_only', 'unclear'] as const
export const polarities = ['none', 'positive', 'negative', 'unclear'] as const
export const reasons = ['clear', 'context_required', 'conflicting', 'uncertain', 'unsupported', 'correction'] as const
export const relativeDates = ['today', 'tomorrow', 'day_after_tomorrow', 'ambiguous'] as const
export const slots = ['morning', 'afternoon', 'evening', 'ambiguous'] as const

export const inputSchema = z.strictObject({
  message: z.string().max(messageLimit).refine((value) => !/[\p{Surrogate}]/u.test(value)),
  referenceTime: z.number().int().min(0).max(Date.UTC(9999, 11, 26)),
  context: z.strictObject({
    language: z.enum(languages).optional(),
    expected: z.enum(['none', 'date', 'slot', 'address', 'payment', 'refusal', 'confirmation']),
    reason: z.enum(['unreachable', 'address_issue', 'cod_not_ready', 'not_ordered', 'other']).optional(),
    proposal: z.enum(['reschedule', 'address_correction', 'payment_interest', 'parcel_refusal']).optional(),
  }).refine(({ proposal, expected }) => !proposal || expected === 'confirmation'),
})

export const candidateSchema = z.strictObject({
  version: z.literal(version),
  intent: z.enum(intents),
  language: z.enum(languages),
  script: z.enum(scripts),
  dateExpression: z.union([z.enum(relativeDates), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).nullable(),
  slot: z.enum(slots).nullable(),
  references: z.array(z.string().regex(/^p-[0-9a-f-]{36}$/)).max(12),
  addressFields: z.array(z.enum(addressFields)).max(addressFields.length),
  confirmation: z.enum(polarities),
  channel: z.enum(channels),
  ambiguous: z.boolean(),
  reason: z.enum(reasons),
}).refine((value) => {
  const { intent, confirmation, channel, ambiguous, reason, dateExpression, slot } = value
  if (new Set(value.references).size !== value.references.length ||
      new Set(value.addressFields).size !== value.addressFields.length) return false
  if (confirmation === 'positive' && (intent !== 'confirmation' || ambiguous)) return false
  if (confirmation === 'negative' && (intent !== 'rejection' || ambiguous)) return false
  if (intent === 'confirmation' && confirmation !== 'positive') return false
  if (confirmation === 'unclear' && !ambiguous) return false
  if (intent === 'opt_out' ? !['no_contact', 'no_messages'].includes(channel) :
    intent === 'channel_preference' ? !['no_calls', 'no_messages', 'messages_only', 'calls_only', 'unclear'].includes(channel) : channel !== 'none') return false
  if (value.addressFields.length && intent !== 'address_correction') return false
  if ((dateExpression !== null || slot !== null) && !['reschedule', 'correction', 'clarification'].includes(intent)) return false
  if ((intent === 'unknown' || intent === 'clarification' || dateExpression === 'ambiguous' ||
    slot === 'ambiguous' || channel === 'unclear') && !ambiguous) return false
  if (ambiguous) return ['context_required', 'conflicting', 'uncertain'].includes(reason)
  return reason === (intent === 'unsupported' ? 'unsupported' : intent === 'correction' ? 'correction' : 'clear')
})

export type SemanticInput = z.infer<typeof inputSchema>
export type Candidate = z.infer<typeof candidateSchema>
export type Placeholder = Readonly<{ id: string; kind: typeof placeholderKinds[number]; value: string }>
