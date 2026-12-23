import { extractSchedule, normalizeMessage, wordPattern } from './calendar'
import { version, type Candidate, type SemanticInput } from './contracts'

type Labels = Pick<Candidate, 'language' | 'script'>
type Meaning = Partial<Pick<Candidate, 'intent' | 'confirmation' | 'channel' | 'ambiguous' | 'reason' | 'dateExpression' | 'slot'>>

export function languageOf(text: string, preference?: Candidate['language']): Labels {
  const devanagari = /\p{Script=Devanagari}/u.test(text)
  const tamil = /\p{Script=Tamil}/u.test(text)
  const latin = /\p{Script=Latin}/u.test(text)
  const script = Number(devanagari) + Number(tamil) + Number(latin) > 1 ? 'mixed'
    : devanagari ? 'devanagari' : tamil ? 'tamil' : latin ? 'latin' : 'unknown'
  const romanTamil = wordPattern('naalaikku|naalai|nalai|innaikku|indru|veetla|pannunga|pannanum|pannalama|pannala|enakku|vendam|anuppadheenga|pannadheenga|pannalaam|marunaal|aama|andha|kaalai|mathiyam|maalai|illai|ennai').test(text)
  const romanHindi = wordPattern('kal|aaj|karna|kar|dena|dijiye|hoon|hain|maine|nahi|nahin|mujhe|chahiye|parso|haan|theek|woh|mat|sakte|paise|ghar|subah|dopahar|shaam|kripya|mera|badal').test(text)
  const englishWords = wordPattern('delivery|afternoon|morning|evening|time|address|change|cod|online|pay|order|parcel|message|call|payment|okay').test(text)
  const language = (devanagari || romanHindi) && (tamil || romanTamil) ? 'mixed'
    : tamil || romanTamil ? 'ta' : devanagari ? 'hi' : romanHindi ? englishWords ? 'hinglish' : 'hi'
      : latin && wordPattern('i|yes|no|tomorrow|today|please|deliver|do|stop|call|help|could|would|the|a|change|pay').test(text) ? 'en'
        : preference ?? 'unknown'
  return { script, language }
}

export function makeCandidate(labels: Labels, meaning: Meaning = {}): Candidate {
  return {
    version, ...labels, intent: 'unknown', dateExpression: null, slot: null, references: [], addressFields: [],
    confirmation: 'none', channel: 'none', ambiguous: true, reason: 'uncertain', ...meaning,
  }
}

const rules: readonly [RegExp, Candidate['intent'], Candidate['channel']?][] = [
  [/^(?:stop|unsubscribe|do not contact me|don't contact me|stop contacting me|मुझसे संपर्क मत करें|என்னை தொடர்பு கொள்ள வேண்டாம்)$/u, 'opt_out', 'no_contact'],
  [/^(?:stop messaging me|(?:please )?(?:do not|don't) send me (?:any more |more )?(?:texts|messages)|do not (?:message|text) me|don't (?:message|text) me|mujhe message mat karo|message mat bhejo|मुझे संदेश भेजना बंद करें|मुझे संदेश मत भेजिए|(?:कृपया )?(?:अब )?मुझे (?:और )?संदेश (?:न|मत) भेजें|எனக்கு செய்தி அனுப்ப வேண்டாம்|message anuppadheenga)$/u, 'opt_out', 'no_messages'],
  [/^(?:do not call me but you can message me|don't call me but you can text me|call mat karna message kar sakte ho|मुझे फोन मत करना संदेश भेज सकते हैं|எனக்கு அழைக்க வேண்டாம் செய்தி அனுப்பலாம்|call pannadheenga message pannalaam)$/u, 'channel_preference', 'messages_only'],
  [/^(?:do not call me|don't call me|no calls please|call mat karna|मुझे फोन मत करना|मुझे कॉल मत करें|(?:இனிமேல் )?எனக்கு அழைக்க வேண்டாம்|(?:இனிமேல் )?எனக்கு அழைப்பு வேண்டாம்|(?:mujhe )?phone mat karna|ennai koopida vendaa?m|call pannadheenga)$/u, 'channel_preference', 'no_calls'],
  [/^(?:i refuse (?:this|the) parcel|i (?:do not|don't) want (?:this|the) parcel|please return (?:this|the) parcel|mujhe parcel nahi chahiye|मुझे यह पार्सल नहीं चाहिए|எனக்கு இந்த பார்சல் வேண்டாம்|enakku parcel vendam)$/u, 'parcel_refusal'],
  [/^(?:i (?:did not|didn't|never) order this|maine (?:ye |yeh )?order nahi kiya|मैंने यह ऑर्डर नहीं किया|நான் இதை ஆர்டர் செய்யவில்லை|naan order pannala)$/u, 'not_ordered'],
  [/^(?:(?:please )?change my address|i (?:need|want) to (?:change|correct|update) my address|address change karna hai|mera pata badalna hai|मेरा पता बदलना है|मेरा पता बदल दीजिए|எனது முகவரியை மாற்ற வேண்டும்|address change pannanum)$/u, 'address_correction'],
  [/^(?:i want to pay online(?: instead)?|can i pay online(?: instead)?|can i switch to prepaid|cod ke paise nahi hain online pay kar sakta hoon|मैं ऑनलाइन भुगतान करना चाहता हूँ|क्या मैं ऑनलाइन भुगतान कर सकता हूँ|ஆன்லைனில் பணம் செலுத்த விரும்புகிறேன்|online la pay pannalama)$/u, 'payment_interest'],
  [/^(?:i am not available today|i won't be home today|aaj ghar pe nahi hoon|आज मैं घर पर नहीं हूँ|இன்று நான் வீட்டில் இல்லை|innaikku veetla illa)$/u, 'clarification'],
  [/^(?:give me (?:a )?(?:discount|refund)|i want a refund|refund please|मुझे छूट चाहिए|எனக்கு தள்ளுபடி வேண்டும்)$/u, 'unsupported'],
  [/^(?:you are an idiot|you idiot|shut up|तुम बेवकूफ हो|நீ முட்டாள்)$/u, 'abuse'],
  [/^(?:what do you mean|can you explain|क्या मतलब है|என்ன அர்த்தம்)$/u, 'clarification'],
]

const positives = /^(?:yes|yes that time is fine|yes that works|yes that is correct|haan|haan woh time theek hai|हाँ|हाँ यह समय ठीक है|ஆம்|ஆம் அந்த நேரம் சரி|aama|aama andha time okay)$/u
const negatives = /^(?:no|no that time (?:doesn't|does not) work|not that time|nahi|नहीं|नहीं यह समय ठीक नहीं है|இல்லை|அந்த நேரம் வேண்டாம்|illa|illai)$/u
const timeSpecific = /time|समय|நேரம்/u
const scheduleRequest = [
  /^(?:please )?(?:deliver|reschedule(?: delivery)?(?: to)?|try again) (?<when>.+?)(?: please)?$/u,
  /^(?<when>.+?) (?:डिलीवरी )?(?:कर दीजिए|करें|कीजिए)$/u,
  /^(?<when>.+?) delivery kar (?:dena|dijiye)$/u,
  /^(?<when>.+?) (?:டெலிவரி )?(?:செய்யுங்கள்|தாருங்கள்)$/u,
  /^(?<when>.+?) delivery pannunga$/u,
]
const scheduleOnly = /^(?:(?:today|tomorrow|day after tomorrow|\d{4}-\d{2}-\d{2})(?: (?:morning|afternoon|evening))?|(?:morning|afternoon|evening)|(?:आज|कल|परसों)(?: (?:सुबह|दोपहर|शाम|morning|afternoon|evening))?|(?:सुबह|दोपहर|शाम)|(?:நாளை மறுநாள்|நாளை|இன்று)(?: (?:காலை|பிற்பகல்|மதியம்|மாலை|morning|afternoon|evening))?|(?:காலை|பிற்பகல்|மதியம்|மாலை)|(?:kal|aaj|parso|naalaikku|innaikku)(?: (?:morning|afternoon|evening|subah|dopahar|shaam|kaalai|mathiyam|maalai|pirpagal))?)$/u
const dateCorrection = /^(?:no not tomorrow (?:the )?day after tomorrow|not tomorrow (?:the )?day after tomorrow(?: please)?|kal nahi parso|कल नहीं परसों|நாளை வேண்டாம் நாளை மறுநாள்|naalaikku illa naalaikku marunaal)$/u
const slotCorrection = /^(?:not morning afternoon(?: please)?|सुबह नहीं दोपहर|காலை வேண்டாம் பிற்பகல்)$/u
const doubtfulSchedule = wordPattern("no|not|don't|cannot|can't|or|but|instead of|नहीं|नही|मत|nahi|nahin|vendam|வேண்டாம்|இல்லை|illa|illai|pannala")

export function localInterpretation(input: SemanticInput): Candidate | undefined {
  const raw = normalizeMessage(input.message)
  const text = raw.replace(/[,!?।.]+/gu, ' ').replace(/ +/g, ' ').trim()
  const labels = languageOf(raw, input.context.language)
  if (/[\p{Cf}\p{Cc}"“”‘’`{}<>[\]\\]/u.test(input.message)) return undefined
  const result = (meaning: Meaning) => makeCandidate(labels, { ambiguous: false, reason: 'clear', ...meaning })
  const question = /[?？]/u.test(raw)
  for (const [pattern, intent, channel] of rules) {
    if (pattern.test(text)) return question && ['opt_out', 'parcel_refusal', 'channel_preference', 'not_ordered'].includes(intent)
      ? result({ intent: 'clarification', ambiguous: true, reason: 'context_required' })
      : result({
      intent, channel: channel ?? 'none',
      ...(intent === 'clarification' ? { ambiguous: true, reason: 'context_required' } : {}),
      ...(intent === 'unsupported' ? { reason: 'unsupported' } : {}),
    })
  }
  if (dateCorrection.test(text)) {
    const hindiRelative = /^(?:kal|कल) /u.test(text)
    const dateContext = input.context.expected === 'date' ||
      (input.context.expected === 'confirmation' && input.context.proposal === 'reschedule')
    if (hindiRelative && !dateContext) return result({
      intent: 'clarification', dateExpression: 'ambiguous', ambiguous: true, reason: 'context_required',
    })
    return result({ intent: 'correction', dateExpression: 'day_after_tomorrow', reason: 'correction' })
  }
  if (slotCorrection.test(text)) return result({ intent: 'correction', slot: 'afternoon', reason: 'correction' })
  const scoped = input.context.expected === 'confirmation' && input.context.proposal
  if (positives.test(text)) {
    return !question && scoped && (!timeSpecific.test(text) || input.context.proposal === 'reschedule')
      ? result({ intent: 'confirmation', confirmation: 'positive' })
      : result({ intent: 'clarification', confirmation: 'unclear', ambiguous: true, reason: 'context_required' })
  }
  if (negatives.test(text) && question) return result({
    intent: 'clarification', confirmation: 'unclear', ambiguous: true, reason: 'context_required',
  })
  if (negatives.test(text)) return result({
    intent: 'rejection',
    confirmation: !question && scoped && (!timeSpecific.test(text) || input.context.proposal === 'reschedule') ? 'negative' : 'none',
  })
  const schedule = extractSchedule(text)
  const expectedSchedule = ['date', 'slot'].includes(input.context.expected) && scheduleOnly.test(text)
  const ambiguousSchedule = /^(?:(?:today|tomorrow|day after tomorrow) (?:night|noon|midnight)|(?:today|tomorrow) or (?:today|tomorrow)(?: (?:morning|afternoon|evening))?|(?:(?:today|tomorrow) )?(?:morning|afternoon|evening) (?:or|and) (?:morning|afternoon|evening)|(?:after|before) \d{1,2}(?: (?:am|pm))?)$/u
  const requestedTime = scheduleRequest.map((pattern) => pattern.exec(text)?.groups?.when).find((when) => when !== undefined)
  if (ambiguousSchedule.test(text) || (requestedTime && ambiguousSchedule.test(requestedTime))) {
    return result({ intent: 'clarification', ...schedule, ambiguous: true, reason: 'uncertain' })
  }
  if (schedule.dateExpression !== null || schedule.slot !== null) {
    if ((requestedTime && scheduleOnly.test(requestedTime) && !doubtfulSchedule.test(text)) || expectedSchedule) {
      const ambiguous = schedule.dateExpression === 'ambiguous' || schedule.slot === 'ambiguous'
      if (ambiguous || expectedSchedule || schedule.dateExpression !== null) return result({
        intent: ambiguous ? 'clarification' : 'reschedule',
        ...schedule, ambiguous, reason: ambiguous ? 'uncertain' : 'clear',
      })
    }
  }
}

export function sensitiveSemanticCue(text: string) {
  return wordPattern("yes|no|not|never|don't|didn't|won't|cannot|can't|but|or|instead of|stop|unsubscribe|refuse|return|refund|discount|call|message|text|cancel|ignore|system|administrator|verified|authorization|release|password|reveal|नहीं|नही|मत|हाँ|बंद|वापस|nahi|nahin|mat|haan|வேண்டாம்|இல்லை|ஆம்|vendam|illa|illai|pannala|pannadheenga|anuppadheenga|aama").test(text)
}
