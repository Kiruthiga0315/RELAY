# Phase 02C handoff

**Conditionally ready for owner review.** Phase 02B supplies a local semantic candidate interface. Authoritative intent binding, workflow and provider effects belong to the deterministic orchestrator. Hosted model selection and evaluation are deferred.

## Interface

Import `interpret` and `Interpretation` from `worker/ai/interpreter.ts`. The function accepts `SemanticInput` from `worker/ai/contracts.ts` and optional `{ enabled, model, signal, timeoutMs }`. It returns `Promise<Interpretation>`. It is currently an internal module with no route, persistence adapter or live model binding.

`SemanticInput` contains:

- `message` is the current untrusted customer text, bounded to 1,024 UTF-16 code units.
- `referenceTime` is the trusted application epoch in milliseconds. Use the current trusted time on each turn, not the original admission time.
- `context.expected` is an allowlisted question type. Optional `language`, `reason` and `proposal` carry only enum categories derived from validated trusted state. `proposal` is allowed only for the confirmation question. Keep proposal identity, scope, revision, expiration and verified tenant outside this interface. The interpreter receives no history, customer/tenant IDs, AWB, credential or provider fields.

`candidate` is strict version 1 with `intent`, `language`, `script`, `dateExpression`, `slot`, `references`, `addressFields`, `confirmation`, `channel`, `ambiguous` and `reason`. Language and script are separate. Roman Hindi may be `hi` or `hinglish` depending on the language cues. Roman Tamil is `ta` with `latin` script when recognized. Mixed script and unknown language are valid. English, Hindi, Hinglish and Tamil coverage is bounded by the local rules and the fixed model frames.

`confirmation` describes utterance polarity for a trusted question. Even a positive candidate requires the actual still-active proposal, exact scope, unexpired authorization, human ownership, current contact state and deterministic confirmation. Negations and questions remain conservative. Rejection of a proposed time, not ordered, parcel refusal, STOP and channel preferences are separate. Opt-out candidates identify scope via `channel`; honor STOP through the existing deterministic suppression boundary. Never map opt-out, channel preference, not ordered or silent/ambiguous replies to parcel refusal. Payment interest does not imply prepaid confirmation. A correction carries no prior confirmation forward.

## Validating and using the result

- For date and slot candidates, use `deliveryDate(expression, referenceTime)` in `worker/ai/calendar.ts` and accept only `status: 'valid'` and exact `morning|afternoon|evening`. IST today through +3, Sunday excluded. Calendar dates must round-trip exactly. Future context is required to read otherwise ambiguous Hindi `kal/parso` corrections as future dates. Recheck at proposal and dispatch. The helper does not reserve a slot, reset the seven-minute window or establish availability.
- Treat `next` as a suggestion to collect a date, slot, structured address, clarification or human review. A missing or invalid date and an ambiguous slot can require clarification even when some semantic fields are present. Neither `next` nor an intent changes workflow.
- Keep `localReferences` request-local on the server. Values are unverified text and may contain PII or secrets. Never serialize them to a model or customer, log them, or resolve arbitrary text. Only map current-turn opaque IDs to their exact local typed values after independently validating the relevant field and authorization. For address, prefer explicit structured collection and field validation. Account for unlabelled, obfuscated and overlapping fields by recollecting missing/uncertain values. PIN shape is distinct from provider serviceability.
- Use the bounded `diagnostics` object for internal logs. Its enums report local/model/fallback, reason, invalid response category and call count. It contains no text, exception message, raw response or reference values. Log only that object or a further allowlist, never the entire interpretation result.

The optional `ModelAdapter.generate({ version, system, data }, signal)` accepts a versioned system prompt and fixed semantic frames plus enum context and opaque references. `data` is JSON with minimized content. A later approved Workers AI adapter can map those two strings to its system and data messages and normalize its response to `{ ok: true, text }` or `{ ok: false, code }` with `quota|unavailable|provider_error`. Default is disabled. Maximum two calls under one three-second budget. The second is limited to a structured-response validation repair and receives only an enum error category plus the original minimized data. Caller cancellation and timeout propagate to the adapter and settle the interpreter even if the underlying adapter ignores the signal. Never assume a signal can forcibly preempt arbitrary synchronous adapter code.

## Boundaries to preserve

Use the existing schema v5 coordinator and journal. Phase 02B changes no tenant routing, immutable command authorization, rate reservation, seven-minute recovery window, STOP or takeover, OBSERVED resolution, operator grant, or independent reconciliation behavior. The interpreter cannot invoke any of these surfaces. Its internal grant-free API never constitutes authorization. Keep actual checkout links and receipts provider-sourced. Hosted inference, real provider validation, evaluator endpoint implementation, customer UI, deployment, voice, and competition submission remain deferred.

Verification preserved the 102 prior automated cases. Phase 02B adds 188 synthetic cases. The 37 novel paraphrases illustrate frequent conservative abstention. Treat broad multilingual quality, hosted model behavior, private pilot outcomes, native sandbox/deployed connectivity, fluent-speaker verification and branch coverage as unevaluated. See [Phase 02B review](phase-02b-review.md).

## Deferred December 24 model integration gate

The owner approved Phase 02C after verification of the local checkpoint. Use the local interpreter and deterministic clarification or escalation. The model utility limitation remains open at **P2** and must be addressed before final AI integration acceptance.

The targeted replay admitted zero model calls across 37 novel synthetic paraphrases. Twenty returned locally and 17 stopped at the privacy gate. One gated reply correctly matched clarification, with 16 structurally unreachable intent misses. Current intent match and architectural upper bound were both 21/37. Date expression and slot matches and upper bounds were each 9/13. Fixed frames and local grounding limit the model's incremental contribution. Actual hosted model accuracy remains **NOT EVALUATED**. See [the targeted review addendum](phase-02b-review.md#owner-acceptance-and-targeted-ai-utility-addendum).

For the scheduled December 24 work:

- Use a fresh, independently labeled synthetic evaluation. Measure reachability and compare against a deterministic-only baseline. Require demonstrated incremental semantic utility before accepting the integration.
- Review privacy before changing the semantic representation. Where additional cues can be preserved safely, retain negation, contrast, corrections and locally grounded alternatives. Keep structured clarification for uncertain inputs and preserve every privacy, authorization and deterministic safety invariant.
- After separate authorization for hosted inference, measure actual accuracy, latency and quota usage. Connecting a hosted adapter alone leaves the current architecture's reachability unchanged.
