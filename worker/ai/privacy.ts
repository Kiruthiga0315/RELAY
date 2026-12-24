import { extractSchedule, normalizeMessage } from './calendar'
import type { Placeholder, SemanticInput } from './contracts'

// Match the entire residual utterance. Open-ended name/address introductions and
// unfamiliar text never cross the model boundary, even when every word is common.
const schedule = '(?:today|tomorrow|day after tomorrow|[0-9]{4}-[0-9]{2}-[0-9]{2}|aaj|kal|parso|आज|कल|परसों|நாளை மறுநாள்|நாளை|இன்று|naalaikku|naalai|innaikku)'
const slot = '(?:morning|afternoon|evening|सुबह|दोपहर|शाम|காலை|பிற்பகல்|மதியம்|மாலை|subah|dopahar|shaam|kaalai|mathiyam|maalai)'
const timing = `(?: ${schedule}(?: ${slot})?| ${slot})?`
const frames = [
  [new RegExp(`^(?:(?:could|can|would) (?:the )?(?:delivery|parcel) (?:happen|arrive|come)|(?:is|would) (?:a )?delivery (?:possible|available))${timing}(?: please)?$`, 'u'), 'delivery timing question'],
  [new RegExp(`^(?:${schedule} (?:${slot} )?(?:delivery ho sakti hai|डिलीवरी हो सकती है|டெலிவரி செய்ய முடியுமா|delivery varuma))$`, 'u'), 'delivery timing question'],
  [new RegExp(`^(?:could i (?:pay online|switch to prepaid)|would online payment be possible)${timing}(?: please)?$`, 'u'), 'online payment question'],
  [/^(?:could i (?:change|correct|update) (?:my|the) (?:delivery )?address|would it be possible to (?:change|correct) my address)(?: please)?$/u, 'address correction question'],
  [/^(?:could you help(?: please)?|can you help(?: please)?|what are my options)$/u, 'general help question'],
] as const

const labelled = /(?:^|[\n;]|(?<=\s))(?<label>customer name|name|full address|address|street|line1|landmark|pincode|postal code|pin|house|flat|फोन|नाम|पता|पिनकोड|பெயர்|முகவரி|அடையாளம்|அஞ்சல் குறியீடு)\s*[:=]\s*(?<value>[^\n;]+)/giu
const namedKinds: Record<string, Placeholder['kind']> = {
  'customer name': 'name', name: 'name', 'नाम': 'name', 'பெயர்': 'name',
  'landmark': 'landmark', 'அடையாளம்': 'landmark',
  'pin': 'postal_code', 'pincode': 'postal_code', 'postal code': 'postal_code', 'पिनकोड': 'postal_code', 'அஞ்சல் குறியீடு': 'postal_code',
  'फोन': 'phone',
}

const patterns: readonly [Placeholder['kind'], RegExp][] = [
  ['credential', /\b(?:(?:api[ _-]?key|(?:access[ _-]?)?token|password|passphrase|secret|credential)\s*[:=]\s*[\s\S]+|bearer\s+[\w.+/=-]{6,}[\s\S]*|(?:sk-|ghp_|gho_|github_pat_|eyJ)[\w.+/=-]{8,})/giu],
  ['url', /(?:https?:\/\/|upi:\/\/|www\.)[^\s,;]+/giu],
  ['email', /[\w.+-]+@[\w.-]+\.[a-z]{2,}/giu],
  ['tracking', /\b(?:awb|tracking(?: (?:id|number))?)\s*[:#=]?\s*[a-z0-9-]{5,40}\b/giu],
  ['phone', /(?<![\p{L}\p{N}-])(?:\+?[\p{Nd}][\p{Nd} ().-]{7,24}[\p{Nd}])(?![\p{L}\p{N}-])/gu],
]

export function minimize(input: SemanticInput) {
  const references: Placeholder[] = []
  const marker = (kind: Placeholder['kind'], value: string) => {
    const id = `p-${crypto.randomUUID()}`
    references.push({ id, kind, value: value.trim() })
    return ` ${id} `
  }
  if (/[\p{Cf}\p{Surrogate}\p{Cc}]/u.test(input.message.replace(/[\r\n\t]/g, '')) ||
      /[[\]{}<>`\\]|\bp-[a-f0-9-]{8,}/iu.test(input.message.normalize('NFKC'))) return { references, safeText: null, residual: '', schedule: extractSchedule('') }

  const [credentialRule, ...otherPatterns] = patterns
  let masked = input.message.replace(credentialRule[1], (value) => marker(credentialRule[0], value)).replace(labelled, (...args) => {
    const groups: { label: string; value: string } = args.at(-1)
    if (!groups.value.trim() || references.some(({ id }) => groups.value.includes(id))) return groups.value
    return marker(namedKinds[groups.label.toLowerCase()] ?? 'address', groups.value)
  })
  for (const [kind, pattern] of otherPatterns) masked = masked.replace(pattern, (value) => {
    if (kind === 'phone' && /^\d{4}-\d{2}-\d{2}$/.test(normalizeMessage(value))) return value
    return marker(kind, value)
  })
  if (references.length > 12 || input.context.expected === 'address') return { references: references.slice(0, 12), safeText: null, residual: '', schedule: extractSchedule('') }
  const ids = new Set(references.map(({ id }) => id))
  const residual = normalizeMessage(masked).replace(/[,.!?।;]+/gu, ' ').split(/\s+/u)
    .filter((token) => token && !ids.has(token)).join(' ')
  const frame = frames.find(([pattern]) => pattern.test(residual))
  return {
    references,
    // This text comes from the matching frame, never from a customer substring.
    safeText: frame?.[1] ?? null,
    residual,
    schedule: frame ? extractSchedule(residual) : extractSchedule(''),
  }
}
