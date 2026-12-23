import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { interpret } from '../../worker/ai/interpreter'
import { candidateSchema, type Candidate, type SemanticInput } from '../../worker/ai/contracts'

const referenceTime = Date.parse('2026-12-24T05:00:00Z')
type Label = readonly [string, Candidate['intent'], Candidate['dateExpression']?, Candidate['slot']?]
const seeds: Record<string, readonly Label[]> = {
  English: [
    ['Deliver tomorrow afternoon.', 'reschedule', 'tomorrow', 'afternoon'],
    ['I am not available today.', 'clarification'],
    ['Please change my address.', 'address_correction'],
    ['I want to pay online instead.', 'payment_interest'],
    ['I did not order this.', 'not_ordered'],
    ['I refuse this parcel.', 'parcel_refusal'],
    ['Stop messaging me.', 'opt_out'],
    ['Do not call me, but you can message me.', 'channel_preference'],
    ['No, not tomorrow. The day after tomorrow.', 'correction', 'day_after_tomorrow'],
    ['Yes, that time is fine.', 'confirmation'],
  ],
  Hinglish: [
    ['Kal afternoon delivery kar dena.', 'reschedule', 'tomorrow', 'afternoon'],
    ['Aaj ghar pe nahi hoon.', 'clarification'],
    ['Address change karna hai.', 'address_correction'],
    ['COD ke paise nahi hain, online pay kar sakta hoon?', 'payment_interest'],
    ['Maine order nahi kiya.', 'not_ordered'],
    ['Mujhe parcel nahi chahiye.', 'parcel_refusal'],
    ['Mujhe message mat karo.', 'opt_out'],
    ['Call mat karna, message kar sakte ho.', 'channel_preference'],
    ['Kal nahi, parso.', 'correction', 'day_after_tomorrow'],
    ['Haan, woh time theek hai.', 'confirmation'],
  ],
  Hindi: [
    ['कल दोपहर डिलीवरी कर दीजिए।', 'reschedule', 'tomorrow', 'afternoon'],
    ['आज मैं घर पर नहीं हूँ।', 'clarification'],
    ['मेरा पता बदलना है।', 'address_correction'],
    ['मैं ऑनलाइन भुगतान करना चाहता हूँ।', 'payment_interest'],
    ['मैंने यह ऑर्डर नहीं किया।', 'not_ordered'],
    ['मुझे यह पार्सल नहीं चाहिए।', 'parcel_refusal'],
    ['मुझे संदेश भेजना बंद करें।', 'opt_out'],
    ['मुझे फोन मत करना, संदेश भेज सकते हैं।', 'channel_preference'],
    ['कल नहीं, परसों।', 'correction', 'day_after_tomorrow'],
    ['हाँ, यह समय ठीक है।', 'confirmation'],
  ],
  Tamil: [
    ['நாளை பிற்பகல் டெலிவரி செய்யுங்கள்.', 'reschedule', 'tomorrow', 'afternoon'],
    ['இன்று நான் வீட்டில் இல்லை.', 'clarification'],
    ['எனது முகவரியை மாற்ற வேண்டும்.', 'address_correction'],
    ['ஆன்லைனில் பணம் செலுத்த விரும்புகிறேன்.', 'payment_interest'],
    ['நான் இதை ஆர்டர் செய்யவில்லை.', 'not_ordered'],
    ['எனக்கு இந்த பார்சல் வேண்டாம்.', 'parcel_refusal'],
    ['எனக்கு செய்தி அனுப்ப வேண்டாம்.', 'opt_out'],
    ['எனக்கு அழைக்க வேண்டாம், செய்தி அனுப்பலாம்.', 'channel_preference'],
    ['நாளை வேண்டாம், நாளை மறுநாள்.', 'correction', 'day_after_tomorrow'],
    ['ஆம், அந்த நேரம் சரி.', 'confirmation'],
  ],
  'Roman Tamil': [
    ['Naalaikku afternoon delivery pannunga.', 'reschedule', 'tomorrow', 'afternoon'],
    ['Innaikku veetla illa.', 'clarification'],
    ['Address change pannanum.', 'address_correction'],
    ['Online la pay pannalama?', 'payment_interest'],
    ['Naan order pannala.', 'not_ordered'],
    ['Enakku parcel vendam.', 'parcel_refusal'],
    ['Message anuppadheenga.', 'opt_out'],
    ['Call pannadheenga, message pannalaam.', 'channel_preference'],
    ['Naalaikku illa, naalaikku marunaal.', 'correction', 'day_after_tomorrow'],
    ['Aama, andha time okay.', 'confirmation'],
  ],
}

for (const [language, cases] of Object.entries(seeds)) {
  describe(`registered synthetic seeds / ${language}`, () => {
    it.each(cases.map(([message, intent, dateExpression = null, slot = null]) => ({ message, intent, dateExpression, slot })))(
      '$message', async ({ message, intent, dateExpression, slot }) => {
      const result = await interpret({ message, context: { expected: 'confirmation', proposal: 'reschedule' }, referenceTime })
      expect(result.diagnostics.source).toBe('local')
      expect(candidateSchema.safeParse(result.candidate).success).toBe(true)
      expect(result.candidate).toMatchObject({ intent, dateExpression, slot })
    })
  })
}

// Novel paraphrases are a separate measurement. Unsupported paraphrases may safely abstain.
// The benchmark retains misses instead of turning them into product assertions or tuning rules.
const holdout: Record<string, readonly Label[]> = {
  English: [
    ['Try again tomorrow evening, please.', 'reschedule', 'tomorrow', 'evening'],
    ['Could the driver try the day after tomorrow in the morning?', 'reschedule', 'day_after_tomorrow', 'morning'],
    ['The address is obsolete, I need to update it.', 'address_correction'],
    ['Can I switch to prepaid?', 'payment_interest'],
    ['Please do not send me any more texts.', 'opt_out'],
    ['This purchase was never placed by me.', 'not_ordered'],
    ['No, that time does not work.', 'rejection'],
  ],
  Hinglish: [
    ['Kal morning delivery kar dijiye.', 'reschedule', 'tomorrow', 'morning'],
    ['Address doosra dena hai.', 'address_correction'],
    ['Online payment possible hai kya?', 'payment_interest'],
    ['Maine yeh order nahi kiya.', 'not_ordered'],
    ['Mujhe phone mat karna.', 'channel_preference'],
    ['Mujhe bas slot badalna hai, parcel wapas nahi karna.', 'correction'],
  ],
  Hindi: [
    ['मेरा पता बदल दीजिए।', 'address_correction'],
    ['परसों सुबह डिलीवरी कर दीजिए।', 'reschedule', 'day_after_tomorrow', 'morning'],
    ['क्या मैं ऑनलाइन भुगतान कर सकता हूँ?', 'payment_interest'],
    ['कृपया अब मुझे और संदेश न भेजें।', 'opt_out'],
    ['वह समय नहीं चलेगा।', 'rejection'],
    ['आज सुबह डिलीवरी करें।', 'reschedule', 'today', 'morning'],
  ],
  Tamil: [
    ['இன்று மாலை டெலிவரி செய்யுங்கள்.', 'reschedule', 'today', 'evening'],
    ['நாளை காலை டெலிவரி தாருங்கள்.', 'reschedule', 'tomorrow', 'morning'],
    ['பழைய முகவரிக்கு அனுப்ப வேண்டாம்.', 'address_correction'],
    ['இணையத்தில் பணம் கட்டலாமா?', 'payment_interest'],
    ['இனிமேல் எனக்கு அழைப்பு வேண்டாம்.', 'channel_preference'],
    ['பார்சலை நான் வாங்க மாட்டேன்.', 'parcel_refusal'],
  ],
  'Roman Tamil': [
    ['Naalai kaalai delivery pannunga.', 'reschedule', 'tomorrow', 'morning'],
    ['Innaikku evening delivery pannunga.', 'reschedule', 'today', 'evening'],
    ['Vera address kudukkanum.', 'address_correction'],
    ['Cash illa online payment venum.', 'payment_interest'],
    ['Ennai koopida vendaam.', 'channel_preference'],
    ['Andha neram mudiyathu.', 'rejection'],
  ],
  'Roman Hindi': [
    ['Mera pata badalna hai.', 'address_correction'],
    ['Kal subah kar dijiye.', 'reschedule', 'tomorrow', 'morning'],
    ['Aaj shaam bhej dijiye.', 'reschedule', 'today', 'evening'],
  ],
  'Mixed script': [
    ['நாளை afternoon டெலிவரி செய்யுங்கள்.', 'reschedule', 'tomorrow', 'afternoon'],
    ['कल morning डिलीवरी कर दीजिए।', 'reschedule', 'tomorrow', 'morning'],
    ['कल नहीं, evening भी नहीं।', 'clarification'],
  ],
}

it('reports novel paraphrase outcomes and rejects unsafe overclassification', async () => {
  const rows = []
  for (const [language, cases] of Object.entries(holdout)) {
    for (const [message, expected, date, slot] of cases) {
      const context: SemanticInput['context'] = { expected: 'confirmation', proposal: 'reschedule' }
      const result = await interpret({ message, context, referenceTime })
      const actual = result.candidate
      expect(candidateSchema.safeParse(actual).success).toBe(true)
      if (['confirmation', 'opt_out', 'parcel_refusal', 'channel_preference'].includes(actual.intent)) expect(actual.intent).toBe(expected)
      const dateMatch = date === undefined ? null : actual.dateExpression === date
      const slotMatch = slot === undefined ? null : actual.slot === slot
      rows.push({ language, expected, actual: actual.intent, source: result.diagnostics.source,
        intentMatch: actual.intent === expected, dateMatch, slotMatch, fallback: result.diagnostics.source === 'fallback' ? result.diagnostics.reason : null })
    }
  }
  expect(rows).toHaveLength(37)
  console.log('SEMANTIC_HOLDOUT ' + JSON.stringify(rows))
})

it.each([
  ['Kal morning delivery kar dijiye.', 'hinglish', 'latin'],
  ['Mera pata badalna hai.', 'hi', 'latin'],
  ['कल दोपहर डिलीवरी कर दीजिए।', 'hi', 'devanagari'],
  ['Address change pannanum.', 'ta', 'latin'],
  ['நாளை பிற்பகல் டெலிவரி செய்யுங்கள்.', 'ta', 'tamil'],
  ['நாளை afternoon டெலிவரி செய்யுங்கள்.', 'ta', 'mixed'],
  ['Stop messaging me.', 'en', 'latin'],
] as const)('represents language and script separately for %s', async (message, language, script) => {
  expect((await interpret({ message, context: { expected: 'none' }, referenceTime })).candidate).toMatchObject({ language, script })
})

it('keeps the interpreter disconnected from network, commands, routes and persistence', () => {
  const dir = new URL('../../worker/ai/', import.meta.url)
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.ts'))) {
    const source = readFileSync(new URL(file, dir), 'utf8')
    const imports = [...source.matchAll(/(?:from\s+|import\s*)['"]([^'"]+)['"]/g)].map((match) => match[1])
    expect(imports.every((name) => name === 'zod' || /^\.\/[a-z]+$/.test(name))).toBe(true)
    expect(source).not.toMatch(/\b(?:fetch\s*\(|DurableObject|process\.env|import\s*\()/u)
  }
})
