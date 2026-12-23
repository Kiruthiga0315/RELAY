# RELAY Phase 02D handoff

Phase 02C provides a shared server-only conversation interface in the existing tenant Durable Object. Phase 02D requires a separate owner decision. The default Worker continues to expose the existing health route and static application only.

## Internal contracts

| RPC | Arguments | Result |
| --- | --- | --- |
| `startRecovery` | `awb: string, locale?: 'en' \| 'hi' \| 'hinglish' \| 'ta'` | Conversation snapshot and stable opening message when eligible |
| `processRecoveryTurn` | `{ id, messageId, expectedRevision, replyTo?, input }` | Updated snapshot and logical response messages |
| `getRecovery` | `id: string` | Current snapshot, active confirmation prompt, available reminder or silence record, and current command response |
| `takeOverRecovery` | `id: string, workflowRevision: number` | Existing journal takeover acknowledgment or a stale/unknown error |

The trusted server resolves the credential-derived tenant DO first. Customer inputs cannot select a tenant, substitute a credential, specify an AWB for a turn, submit command authorization, or claim an operator role. Keep `takeOverRecovery` on an authenticated operator path. The DO requires a bound tenant. The future transport must also resolve the conversation handle within that tenant on every interaction and verify the caller's right to view private shipment fields.

Initialization uses typed shipment and scoped open NDR reads. It requires one matching open event, an exact shipment match, supported shipment status and an explicit unsuppressed provider state, and respects local quarantine, ownership and suppression. Initialization repeats reuse the same opaque conversation UUID, opening message ID, and original seven-minute AWB deadline. The ID returned to the customer must remain opaque and tenant scoped. Do not use fixture keys or a demo key for an evaluator tenant or assume familiarity with the AWB.

The turn input is a strict discriminated union:

- `{ kind: 'text', text }` with up to 1,024 characters.
- `{ kind: 'date', value: 'YYYY-MM-DD' }` or `{ kind: 'slot', value: 'morning' | 'afternoon' | 'evening' }`.
- `{ kind: 'address', value: { line1, landmark, city, pincode } }` with all fields present.
- `{ kind: 'choice', value }` with `reschedule`, `address`, `prepaid`, `refuse`, `confirm`, `reject`, `no_contact`, `no_calls`, `allow_voice_call`, or `help`.

The text-only address path supports one complete locally collected form, e.g. `Line1: <street and unit>; Landmark: <landmark>; City: <city>; PIN: <six digits>`. Missing or invalid fields prompt collection. Address confirmation uses the protected proposal to render exact fields only inside the authorized customer context. Disable raw request and response logging, including at proxies and in browser telemetry.

Mint opaque stable message IDs on the trusted side. An ordinary turn carries the current conversation revision. Send `replyTo` for the exact proposal the customer was shown. The transition and command journal also check the workflow revision, shipment binding, expiry, deadline, consent, ownership, action validity and outstanding locks. A stale reply never confirms a replacement proposal. Retries with the same accepted message ID return the same logical response if still deliverable. An interrupted turn without an atomic result returns `INTERLEAVED`; recover current state instead of automatically replaying input. The same customer text can describe distinct turns.

A successful result is `{ ok: true, conversation, messages: [{ id, text }] }`. The snapshot includes opaque ID, conversation and workflow revisions, workflow, contact, voice, ownership, locale, reason category, original deadline, active proposal reference, latest ordinary command, separate opt-out status and escalation metadata. Logical message IDs distinguish opening, turn, reminder, silence and command-status records. Delivery acknowledgment and exactly-once external messaging belong to the transport. Recheck consent and ownership at delivery time and deduplicate by logical ID. A confirmation can be retrieved after restart while it remains active. STOP or human takeover fences customer-facing messages. No-reply closure is an internal handoff and must not be turned into an unsolicited second reminder.

`INVALID`, `NOT_FOUND`, `INELIGIBLE`, `PROVIDER_UNAVAILABLE`, `BUSY`, `STALE` and `INTERLEAVED` are safe internal error categories. An unbound DO fails closed before business processing. Keep provider errors and secrets server-side. Takeover uses the independent workflow version and existing authorization scope.

## Effects, consent and pending results

Confirmation admits the existing encrypted command and may return processing before dispatch or reconciliation. Use `getRecovery` for the current truthful customer response. Matching shipment state with no attributable evidence is `OBSERVED`. Acknowledgment does not promote it to `VERIFIED`. Release remains separately authorized and audited. An uncertain write retains the existing lock and does not trigger an automatic replacement or an ordinary retry. The provider can still apply a request already in flight when STOP or takeover arrives.

STOP records local suppression durably first, invalidates proposals and reminders, and fences ordinary queued work. The narrowly scoped provider opt-out is journaled and independently reconciled. Voice preference is separately scoped. A trusted adapter may emit `allow_voice_call` only after an explicit customer action for voice permission, with the current conversation revision and no shipment proposal `replyTo`. Text permission uses exact local consent phrases. A general affirmative, shipment confirmation and silence grant no voice permission. Revocation via explicit text or `no_calls` is durable and `SUPPRESSED` is absorbing. Global STOP prohibits outreach even when the snapshot preserves an earlier voice preference of `ALLOWED`. The preference alone authorizes no call. The owner accepted a single logical reminder after two minutes within the existing seven-minute deadline. Future adapters must honor scheduler retries, delivery cutoff, suppression, rate limits and takeover.

The provider documents prepaid conversion, and the kickoff describes TMS sending the link. The owner accepts the unresolved link field and provenance for synthetic evaluator integration. Report independently verified prepaid mode separately from payment completion and continue withholding unsupported links. C28 and C58 remain partial. Repeated-NDR admission remains deferred to Phase 02F. The Phase 02B P2 AI capability limitation and December 24 gate remain recorded in [AI usage](ai-usage.md). See the [Phase 02C review](phase-02c-review.md) for actual verification and limitations.

## Registered evaluator interface

`POST /api/eval/conversations`

```json
{"awb":"<sandbox AWB>","tms_api_key":"<judge key>"}
```

```json
{"conversation_id":"<opaque id>","messages":[{"text":"<opening>"}]}
```

`POST /api/eval/conversations/{id}/messages`

```json
{"text":"<customer text>"}
```

```json
{"messages":[{"text":"<reply>"}]}
```

Gate evaluator routes with `EVAL_ENABLED` and follow the registered request shapes, including no extra login. Bind the supplied judge key and store it only through the existing encrypted tenant path. Map the opaque handle to tenant scope server-side. The official message request lacks a caller idempotency key or proposal ID. The future adapter must serialize and bind responses to the confirmation actually shown, document limits on distinguishing a transport retry from intentional repeated text, and preserve the exact official response shape. Do not hash customer text as a substitute for a turn identity. Keep truthful pending language if independent evidence is unavailable in the request budget and obtain owner acceptance of that evaluator behavior before release.

Future Phase 02E chat should use the same four RPCs where authorized, generate stable per-turn identity, preserve proposal binding in its UI, and render text safely. Public evaluator or chat routes, deployment, native TMS verification, investigation of repeated NDRs, and hosted inference are outside this checkpoint.

The regression baseline for the adapter is 336 unit cases, 14 local Wrangler sessions and the synthetic private probe. Keep the confirmed-address follow-on on the same recovery session and within its original deadline. It requires a new explicit scheduling request, a fresh proposal and scoped confirmation. Abuse closure remains in force after an in-flight address write reconciles. Evaluator transport identity, binding the reply to the proposal shown, stale confirmation handling and pending response behavior remain Phase 02D review items.
