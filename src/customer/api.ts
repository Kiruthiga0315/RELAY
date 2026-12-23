export type Locale = 'en' | 'hi' | 'hinglish' | 'ta'
export type Slot = 'morning' | 'afternoon' | 'evening'
export type Action = 'reattempt' | 'address' | 'paymentMode' | 'rto'
export type Choice = 'reschedule' | 'address' | 'prepaid' | 'refuse' | 'confirm' | 'reject' | 'no_contact' | 'no_calls' | 'allow_voice_call' | 'help'
export type Address = { line1: string; landmark: string; city: string; pincode: string }
export type Input = { kind: 'text'; text: string } | { kind: 'date'; value: string } | { kind: 'slot'; value: Slot } |
  { kind: 'choice'; value: Choice } | { kind: 'address'; value: Address }
export type Turn = { messageId: string; expectedRevision: number; replyTo?: string; input: Input }
export type Message = { id: string; at: number } & (
  { direction: 'agent'; text: string; acknowledged: boolean; proposalId?: string } |
  { direction: 'customer'; text?: string; input: Exclude<Input, { kind: 'address' | 'text' }> | { kind: 'address' | 'text' };
    delivery: 'accepted' | 'rejected' | 'uncertain' }
)
export type Conversation = {
  ok: true; scope: string; shipment: string; locale: Locale; revision: number; deadline: number; now: number; reason: string
  status: string; contact: 'ALLOWED' | 'SUPPRESSED'; voice: 'UNKNOWN' | 'ALLOWED' | 'SUPPRESSED'
  pinStatus: 'unknown' | 'unserviceable' | null; paymentMode: 'cod' | 'prepaid' | null
  owned: boolean; readOnly: boolean; command: { action: Action; status: string } | null
  proposal: { id: string; kind: Action; expiresAt: number } | null
  draft: { action?: Action; date?: string; slot?: Slot }; dates: string[]; messages: Message[]
}
export class RequestError extends Error {
  constructor(public readonly code: string) { super(code) }
}

export async function customerRequest<T>(path: string, body?: object, signal?: AbortSignal, scope?: string): Promise<T> {
  const timeout = AbortSignal.timeout(15_000)
  const response = await fetch('/api/customer/v1/' + path, {
    credentials: 'same-origin', cache: 'no-store', signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Relay-Conversation': scope ?? '' }, body: JSON.stringify(body) } : {}),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => ({})) as { error?: string }
    throw new RequestError(data.error ?? 'UNAVAILABLE')
  }
  return response.json() as Promise<T>
}
