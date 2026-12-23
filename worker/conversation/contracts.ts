import { z } from 'zod'
import { localInterpretation } from '../ai/local'
import { normalizeMessage } from '../ai/calendar'
import type { Candidate } from '../ai/contracts'

export const locales = ['en', 'hi', 'hinglish', 'ta'] as const
export type Locale = typeof locales[number]
export type Reason = 'unreachable' | 'address_issue' | 'cod_not_ready' | 'refused' | 'other'
export type Action = 'reattempt' | 'address' | 'paymentMode' | 'rto'
export const slot = z.enum(['morning', 'afternoon', 'evening'])
const field = z.string().trim().min(1).max(180).refine((text) => !/[\p{C}<>]/u.test(text))
export const address = z.strictObject({
  line1: field, landmark: field, city: field, pincode: z.string().regex(/^\d{6}$/u),
})
export type Address = z.infer<typeof address>
export const turnInput = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('text'), text: z.string().max(1024) }),
  z.strictObject({ kind: z.literal('date'), value: z.iso.date() }),
  z.strictObject({ kind: z.literal('slot'), value: slot }),
  z.strictObject({ kind: z.literal('address'), value: address }),
  z.strictObject({ kind: z.literal('choice'), value: z.enum([
    'reschedule', 'address', 'prepaid', 'refuse', 'confirm', 'reject', 'no_contact', 'no_calls', 'allow_voice_call', 'help',
  ]) }),
])
export const turnRequest = z.strictObject({
  id: z.uuid(),
  messageId: z.string().regex(/^[a-zA-Z0-9._:-]{1,96}$/u),
  expectedRevision: z.number().int().nonnegative(),
  replyTo: z.uuid().optional(),
  input: turnInput,
})
export type Turn = z.infer<typeof turnRequest>

export function reasonCategory(code: string | undefined): Reason {
  switch (code) {
    case 'CUSTOMER_NOT_REACHABLE':
    case 'FUTURE_DELIVERY_REQUESTED': return 'unreachable'
    case 'ADDRESS_ISSUE': return 'address_issue'
    case 'COD_NOT_READY': return 'cod_not_ready'
    case 'CUSTOMER_REFUSED': return 'refused'
    default: return 'other'
  }
}

export function parseAddressText(text: string): Address | null {
  const fields = new Map<string, string>()
  for (const item of text.trim().split(/[;\n]/u)) {
    const match = /^(line1|landmark|city|pin)\s*:\s*(.+)$/iu.exec(item.trim())
    if (!match || fields.has(match[1].toLowerCase())) return null
    fields.set(match[1].toLowerCase(), match[2])
  }
  const result = address.safeParse({
    line1: fields.get('line1'), landmark: fields.get('landmark'), city: fields.get('city'),
    pincode: normalizeMessage(fields.get('pin') ?? ''),
  })
  return result.success ? result.data : null
}

function directDirective(text: string) {
  return normalizeMessage(text).replace(/[.!।]$/u, '').trim()
}

const voicePermission = /^(?:you can call me|aap mujhe call kar sakte hain|आप मुझे फोन कर सकते हैं|நீங்கள் என்னை அழைக்கலாம்|enakku call pannalaam)$/u
const voiceRevocation = /^(?:i previously allowed calls,? but not anymore|(?:please )?do not call me (?:again|anymore)|(?:please )?stop calling me|no more calls)$/u

export function voiceDirective(text: string): 'allow' | 'suppress' | undefined {
  if (/[\p{C}]/u.test(text)) return
  const directive = directDirective(text)
  if (voicePermission.test(directive)) return 'allow'
  if (voiceRevocation.test(directive)) return 'suppress'
  const parts = directive.split(/,?\s+but\s+/u)
  if (parts.length === 2 && voicePermission.test(parts[0]) && voiceRevocation.test(parts[1])) return 'suppress'
  const local = localInterpretation({ message: text, context: { expected: 'none' }, referenceTime: 0 })
  if (local?.intent === 'channel_preference' && !local.ambiguous && ['no_calls', 'messages_only'].includes(local.channel)) return 'suppress'
}

export function isDirectStop(text: string) {
  if (/[\p{C}]/u.test(text)) return false
  const local = localInterpretation({ message: text, context: { expected: 'none' }, referenceTime: 0 })
  return directDirective(text) === 'stop all contact' || (local?.intent === 'opt_out' && !local.ambiguous)
}

export function isMixedStop(text: string) {
  const normalized = normalizeMessage(text)
  if (/["“”‘’`{}<>\p{Cf}]/u.test(normalized)) return false
  const meaning = (message: string) => localInterpretation({ message, context: { expected: 'date' }, referenceTime: 0 })
  const fields = text.trim().split(/[;\n]/u)
  if (fields.length === 5) {
    const addressFields = fields.filter((field) => !isDirectStop(field.trim()))
    if (addressFields.length === 4 && parseAddressText(addressFields.join(';'))) return true
  }
  const clauses = normalized.split(/\s*(?:;|,?\s+(?:and|but|aur|और|ஆனால்)\s+)\s*/u)
  if (clauses.length < 2 || !clauses.some(isDirectStop)) return false
  for (const clause of clauses) {
    if (isDirectStop(clause) || voiceDirective(clause)) continue
    const candidate = meaning(clause)
    // An unknown clause can turn a STOP token into quotation or reported speech.
    if (!candidate || candidate.ambiguous) return false
    if (!['opt_out', 'reschedule', 'address_correction', 'payment_interest', 'parcel_refusal', 'channel_preference'].includes(candidate.intent)) return false
  }
  return true
}

export function localeFor(candidate: Pick<Candidate, 'language'>, fallback: Locale): Locale {
  const supported = locales.find((locale) => locale === candidate.language)
  return supported ?? fallback
}
