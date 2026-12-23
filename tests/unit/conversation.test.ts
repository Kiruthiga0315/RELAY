import { describe, expect, it } from 'vitest'
import { isMixedStop, parseAddressText, reasonCategory, turnInput, voiceDirective } from '../../worker/conversation/contracts'
import { commandReply, render } from '../../worker/conversation/responses'

describe('conversation boundaries', () => {
  it.each([
    'STOP and reschedule tomorrow', 'मुझे संदेश मत भेजिए; deliver tomorrow', 'Call mat karna; STOP',
    'STOP aur reschedule tomorrow', 'STOP\nLine1: Synthetic Lane; Landmark: Park and Gate; City: Demo City; PIN: 123456',
  ])('recognizes a clear independent STOP in %s', (text) => {
    expect(isMixedStop(text)).toBe(true)
  })
  it.each(['I did not say STOP; reschedule tomorrow', '"STOP"; deliver tomorrow', 'Do not stop messaging me', 'Say STOP; reschedule tomorrow'])('does not suppress from quoted or negated text %s', (text) => {
    expect(isMixedStop(text)).toBe(false)
  })
  it('collects only explicit address labels without inferring missing values', () => {
    expect(parseAddressText('Line1: Synthetic Lane; Landmark: Demo Gate; City: Demo City; PIN: 123456')).toEqual({
      line1: 'Synthetic Lane', landmark: 'Demo Gate', city: 'Demo City', pincode: '123456',
    })
    expect(parseAddressText('Line1: Synthetic Lane; City: Demo City; PIN: 123456')).toBeNull()
    expect(parseAddressText('Line1: Synthetic Lane; Landmark: Demo Gate; City: Demo City; PIN: 123456; PIN: 987654')).toBeNull()
  })
  it('rejects authority fields supplied as structured input', () => {
    expect(turnInput.safeParse({ kind: 'choice', value: 'confirm', parcelRefused: true }).success).toBe(false)
  })
  it('uses the evidenced reason categories and safely handles an unknown value', () => {
    expect(reasonCategory('FUTURE_DELIVERY_REQUESTED')).toBe('unreachable')
    expect(reasonCategory('CUSTOMER_REFUSED')).toBe('refused')
    expect(reasonCategory('INVALID_REASON')).toBe('other')
  })
  it('distinguishes pending, observed, verified and uncertain statuses', () => {
    expect(commandReply('READY', 'reattempt')).toBe('processing')
    expect(commandReply('RESPONSE_UNVERIFIED', 'address')).toBe('pending')
    expect(commandReply('WRITE_UNCERTAIN', 'rto')).toBe('uncertain')
    expect(commandReply('OBSERVED', 'paymentMode')).toBe('observed')
    expect(commandReply('VERIFIED', 'paymentMode')).toBe('verifiedPayment')
    expect(render('en', 'verifiedPayment')).toMatch(/payment.*unconfirmed/i)
  })
})

describe('explicit voice consent', () => {
  it.each([
    'You can call me.', 'Aap mujhe call kar sakte hain.', 'आप मुझे फोन कर सकते हैं।',
    'நீங்கள் என்னை அழைக்கலாம்.', 'Enakku call pannalaam.',
  ])('recognizes exact permission in %s', (message) => {
    expect(voiceDirective(message)).toBe('allow')
  })

  it.each([
    'Do not call me.', 'Call mat karna.', 'मुझे फोन मत करना।', 'எனக்கு அழைக்க வேண்டாம்.',
    'I previously allowed calls, but not anymore.', 'Do not call me, but you can message me.',
    'Please stop calling me.', 'No more calls.', 'You can call me, but do not call me anymore.',
  ])('recognizes explicit call refusal in %s', (message) => {
    expect(voiceDirective(message)).toBe('suppress')
  })

  it.each([
    'I did not say you can call me.', 'Can someone call me?', 'He said you can call me.',
    'You can call me?', '"You can call me."', 'If I said you can call me...', 'You can call me\u200b.',
    'You can call me…',
    'Yes, tomorrow afternoon.', 'हाँ।', 'ஆம்.', '', 'Please reschedule delivery to tomorrow afternoon.',
    'क्या आप मुझे फोन कर सकते हैं?', 'Nahi, aap mujhe call kar sakte hain?', 'நீங்கள் என்னை அழைக்கலாமா?',
    'You can call me, but STOP all contact.',
  ])('grants neither permission nor refusal for %j', (message) => {
    expect(voiceDirective(message)).toBeUndefined()
  })

  it('gives an independent global STOP priority over exact voice permission', () => {
    expect(isMixedStop('You can call me, but STOP all contact.')).toBe(true)
    expect(isMixedStop('"You can call me", but STOP all contact.')).toBe(false)
  })

  it('only accepts the explicit voice choice as a structured input', () => {
    expect(turnInput.safeParse({ kind: 'choice', value: 'allow_voice_call' }).success).toBe(true)
    expect(turnInput.safeParse({ kind: 'choice', value: 'yes', voice: 'ALLOWED' }).success).toBe(false)
  })
})
