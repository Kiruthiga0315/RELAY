import type { Candidate } from './contracts'

const dayMs = 86_400_000
const ist = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })

export function normalizeMessage(message: string) {
  return message.normalize('NFKC').toLowerCase().replace(/[०-९௦-௯]/gu, (digit) =>
    String(digit.charCodeAt(0) - (digit >= '௦' ? '௦' : '०').charCodeAt(0)),
  ).replace(/\s+/gu, ' ').trim()
}

export function wordPattern(words: string) {
  return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${words})(?![\\p{L}\\p{M}\\p{N}])`, 'gu')
}

const expressions = [
  ['day_after_tomorrow', 'day after tomorrow|नாளை மறுநாள்|naalaikku marunaal|naalai marunaal'],
  ['tomorrow', 'tomorrow|நாளை|naalaikku|naalai|nalai'],
  ['today', 'today|आज|aaj|இன்று|innaikku|indru'],
] as const
const slotWords = [
  ['morning', 'morning|सुबह|subah|காலை|kaalai|kaalaile'],
  ['afternoon', 'afternoon|दोपहर|dopahar|dopehar|பிற்பகல்|மதியம்|mathiyam|pirpagal'],
  ['evening', 'evening|शाम|shaam|sham|மாலை|maalai|saayankaalam'],
] as const

export function extractSchedule(value: string): Pick<Candidate, 'dateExpression' | 'slot'> {
  let text = normalizeMessage(value)
  const dates = new Set<string>()
  const iso = /(?<![\p{L}\p{M}\p{N}])\d{4}-\d{2}-\d{2}(?![\p{L}\p{M}\p{N}])/gu
  text = text.replace(iso, (match) => { dates.add(match); return ' ' })
  for (const [name, words] of expressions) {
    text = text.replace(wordPattern(words), () => { dates.add(name); return ' ' })
  }
  const hindiRelative = wordPattern('कल|kal|परसों|परसो|parso|parson')
  const hindiMatches = [...text.matchAll(hindiRelative)].map(([match]) => match)
  if (hindiMatches.length) {
    // Only allow future readings in explicitly future delivery constructions.
    const future = /(?:कर दीजिए|कर देना|करें|कीजिए|kar dena|kar dijiye|chahiye|करना है)/u.test(text)
    for (const word of hindiMatches) {
      dates.add(future ? (/^(कल|kal)$/u.test(word) ? 'tomorrow' : 'day_after_tomorrow') : 'ambiguous')
    }
  }
  if (/\b(?:next|this|on) (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\b\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\b/u.test(text)) dates.add('ambiguous')
  const selectedSlots = slotWords.filter(([, words]) => wordPattern(words).test(text)).map(([slot]) => slot)
  const unsupportedTime = wordPattern('night|noon|midnight|रात|raat|இரவு|iravu|after [0-9]+|before [0-9]+|[0-9]+ ?(?:am|pm)').test(text)
  return {
    dateExpression: dates.size > 1 ? 'ambiguous' : [...dates][0] ?? null,
    slot: unsupportedTime || selectedSlots.length > 1 ? 'ambiguous' : selectedSlots[0] ?? null,
  }
}

export type DateResult =
  | { status: 'valid'; date: string }
  | { status: 'missing' | 'ambiguous' | 'invalid' | 'past' | 'outside_window' | 'sunday' }

export function deliveryDate(expression: Candidate['dateExpression'], referenceTime: number): DateResult {
  if (expression === null) return { status: 'missing' }
  if (expression === 'ambiguous') return { status: 'ambiguous' }
  if (!Number.isSafeInteger(referenceTime) || referenceTime < 0 || referenceTime > Date.UTC(9999, 11, 26)) return { status: 'invalid' }
  const parts = ist.formatToParts(referenceTime)
  const part = (type: string) => parts.find((item) => item.type === type)?.value
  const today = Date.parse(`${part('year')}-${part('month')}-${part('day')}T00:00:00Z`)
  const offset = expression === 'today' ? 0 : expression === 'tomorrow' ? 1 : expression === 'day_after_tomorrow' ? 2 : undefined
  if (offset === undefined && !/^\d{4}-\d{2}-\d{2}$/.test(expression)) return { status: 'invalid' }
  const date = new Date(offset === undefined ? `${expression}T00:00:00Z` : today + offset * dayMs)
  const timestamp = date.getTime()
  if (!Number.isFinite(timestamp) || (offset === undefined && date.toISOString().slice(0, 10) !== expression)) return { status: 'invalid' }
  if (timestamp < today) return { status: 'past' }
  if (timestamp > today + 3 * dayMs) return { status: 'outside_window' }
  if (date.getUTCDay() === 0) return { status: 'sunday' }
  return { status: 'valid', date: date.toISOString().slice(0, 10) }
}
