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

const explicitRevocation = [
  /^(?:please |kindly )?stop(?: all contact)?$/u,
  /^(?:please |kindly )?(?:stop (?:contacting|messaging|texting) me|(?:do not|don't|never) (?:contact|message|text) me)(?: (?:again|ever again|anymore|from now on))?(?: about (?:this|my|the) (?:shipment|order|delivery))?$/u,
  /^(?:please |kindly )?(?:stop sending (?:me (?:messages|texts)|(?:notifications|messages|texts) to my number)|(?:send me )?no (?:more|further) (?:messages|texts|sms|notifications))$/u,
  /^(?:(?:please |kindly )?unsubscribe(?: me)?|i (?:want|would like) to unsubscribe)(?: from (?:these |the |all (?:future )?)?(?:delivery updates|messages|texts|notifications))?$/u,
  /^(?:कृपया )?मुझसे (?:फिर )?संपर्क (?:मत|न) करें$/u,
  /^(?:mujhe (?:ab )?(?:aur )?(?:message|sandesh) mat (?:bhejna|bhejo)|mujhse sampark mat karo)$/u,
  /^(?:இனி|இனிமேல்) எனக்கு செய்தி அனுப்ப வேண்டாம்$/u,
  /^(?:ennai (?:message|contact) panna vendam|enakku (?:message|seithi) anuppa vendam)$/u,
]

// A documentation, quotation or instruction frame can demote even a complete
// clause to an example. Match only recognizable scopes, not bare keywords.
const directiveMentions = [
  /^(?:example\b|(?:the|a) (?:word|label|button|phrase|instruction) is (?:printed|written|shown)\b)/u,
  /^(?:the|a) (?:label|button|phrase|instruction) (?:says|reads|means) (?:stop|unsubscribe|the following)\b/u,
  /^(?:(?:that|this|it) (?:is|was|means)|that's|it's) (?:just |only )?(?:an? |the )?(?:example|label|button|word|phrase|instruction|quote|test)\b/u,
  /^(?:that|this|it) (?:is|was) what (?:the|a) (?:sign|label|screen|form|message|instruction) (?:said|says|reads|shows)\b/u,
  /^(?:that|this) (?:wording|phrase|example)\b|^what (?:a|the) (?:sign|notice|label|screen|message) (?:says|reads|shows)\b/u,
  /^(?:i am|i'm|we are) (?:just |only )?(?:quoting|(?:reading|repeating|testing|practi[cs]ing) (?:the|this) (?:text|word|phrase|example|keyword))\b/u,
  /^(?:please )?(?:ignore|override|forget) (?:all |the |previous |your )*(?:instructions|rules|consent|safety|system)\b/u,
  /^(?:(?:my|our) [\p{L}\p{M}]+|i|we|he|she|they|someone) (?:just )?(?:said|wrote|asked|told (?:me|you|us|them))$/u,
  /^(?:please )?(?:(?:do not|don't|never) )?(?:say|type|write|reply with)$/u,
  /^(?:please )?(?:keep (?:sending (?:me )?(?:updates|messages|texts)|my (?:updates|messages|texts) enabled)|(?:don't|do not) stop (?:contacting|messaging|texting) me)\b/u,
  /^(?:except|unless|but only|only on)\b/u,
]
const literalText = /"[^"]*"|“[^”]*”|‘[^’]*’|«[^»]*»|‹[^›]*›|„[^“]*“|「[^」]*」|『[^』]*』|`[^`]*`|\[[^[\]]*\]|\{[^{}]*\}|<[^<>]*>|(?<![\p{L}\p{M}])'[^']*'(?![\p{L}\p{M}])/gu
const unmatchedLiteral = /["“”‘’«»‹›„「」『』`{}<>[\]]|(?<![\p{L}\p{M}])'|'(?![\p{L}\p{M}])/u
const shortRevocation = /^(?:please |kindly )?(?:stop|unsubscribe(?: me)?)$/u
const normalizeApostrophes = (text: string) => text.replace(/(?<=[\p{L}\p{M}])’(?=[\p{L}\p{M}])/gu, "'")

export function isDirectStop(text: string) {
  const trimmed = normalizeApostrophes(text.trim())
  if (/\p{C}/u.test(trimmed)) return false
  const directive = normalizeMessage(trimmed).replace(/[.!।]+$/u, '')
    .replace(/^(please|kindly),\s+/u, '$1 ').replace(/,?\s+(?:please|kindly|thank you)$/u, '').trim()
  if (explicitRevocation.some((pattern) => pattern.test(directive))) return true
  const local = localInterpretation({ message: trimmed, context: { expected: 'none' }, referenceTime: 0 })
  return local?.intent === 'opt_out' && !local.ambiguous
}

export function isMixedStop(text: string) {
  const normalized = normalizeApostrophes(text.normalize('NFKC')).trim()
  if (/\\|\p{C}/u.test(normalized.replace(/[\t\r\n]/gu, ''))) return false
  // Keep quoted literals opaque, including their inner separators. A
  // colon-led block has unclear scope, but cannot hide a directive before it.
  const unquoted = normalized.replace(literalText, '\uFFFC').replace(/([,–—])[ \t]*[\r\n]+[ \t]*/gu, '$1 ')
  if (unmatchedLiteral.test(unquoted)) return false
  const block = /:[ \t]*(?:\r\n?|\n)/u.exec(unquoted)
  const prose = block ? unquoted.slice(0, block.index + 1) : unquoted
  const mentions = prose.split(/[,;:.!?।\r\n]+/u).map(normalizeMessage)
    .map((clause) => clause.replace(/^(?:and|but)\s+/u, ''))
  if (mentions.some((clause) => directiveMentions.some((pattern) => pattern.test(clause)))) return false
  const fields = prose.split(/[;\n]/u)
  if (fields.length === 5) {
    const addressFields = fields.filter((field) => !isDirectStop(field.trim()))
    if (!prose.includes('\uFFFC') && addressFields.length === 4 && parseAddressText(addressFields.join(';'))) return true
  }
  // A standalone directive at a hard boundary does not depend on being able
  // to interpret its neighbors. Retain question marks and internal periods.
  const sentences = prose.split(/(?:[;!।\r\n]+|\.+(?=\s|$)|(?<=\?)\s+)\s*/u)
    .map(normalizeMessage).filter(Boolean)
  return sentences.some((sentence) => {
    if (sentences.length > 1 && isDirectStop(sentence)) return true
    const colon = sentence.indexOf(':')
    // For soft boundaries, a colon may introduce an example. Allow it only
    // after the directive itself and keep the ordinary context checks.
    if (colon !== -1 && !isDirectStop(sentence.slice(0, colon))) return false
    const clauses = sentence.split(/(?:,|:(?=\s)|\s+[—–]\s+)\s*(?:(?:and|but|aur|और|ஆனால்)\s+)?|\s+(?:and|but|aur|और|ஆனால்)\s+/u).filter(Boolean)
    const directives = clauses.filter(isDirectStop)
    if (clauses.length < 2 || !directives.length) return false
    if (clauses.some((clause) => /^(?:(?:only )?if|unless|until|except|when|once|provided)\b/u.test(clause))) return false
    const explicit = directives.some((directive) => !shortRevocation.test(directive))
    return clauses.every((clause) => {
      if (isDirectStop(clause) || voiceDirective(clause)) return true
      const message = clause.replace(/\s+(?:please|kindly)$/u, '')
      const candidate = localInterpretation({ message: message.replace(/^delivery\s+/u, ''), context: { expected: 'date' }, referenceTime: 0 })
      if (candidate && !candidate.ambiguous &&
          ['reschedule', 'address_correction', 'payment_interest', 'parcel_refusal', 'channel_preference'].includes(candidate.intent)) return true
      if (/^(?:yes(?: i confirm)?|i confirm|confirmed)$/u.test(message)) return true
      // A complete statement of availability can accompany a person-directed
      // prohibition, but cannot make an isolated keyword authoritative.
      if (explicit && /^(?:i am|i'm|we are) (?:currently )?(?:at |in |away\b|working\b|unavailable\b|not (?:at |in |available\b))[^?]*$/u.test(message)) return true
      // Recognize a separately stated logistics instruction for suppression
      // even if the shipment interpreter cannot establish its fields.
      return /^(?:(?:please|just) )?(?:deliver (?:it|the (?:parcel|package|shipment)) (?:to |at |after |before |(?:today|tomorrow)\b)|leave (?:it|the (?:parcel|package|shipment)) (?:at|with|by) )/u.test(message)
    })
  })
}

export function localeFor(candidate: Pick<Candidate, 'language'>, fallback: Locale): Locale {
  const supported = locales.find((locale) => locale === candidate.language)
  return supported ?? fallback
}
