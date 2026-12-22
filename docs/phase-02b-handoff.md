# Phase 02B handoff

**Readiness: CONDITIONALLY READY for owner review.** Phase 02A prepares the internal integration foundation. Native sandbox and deployment connectivity remain unmeasured. Never enable live writes without precise owner authorization. The registered evaluator's handling of truthful pending/observed outcomes remains a later integration question.

## Verified foundation

Starting main checkpoint `a29cb7ac2c6d17dbf4402d6d9c85f3c35d7a982d`. The authoritative v2 digest is unchanged. Schema v5 retains the previous encrypted journal, immutable authorization version, mutable projection cursor and per-tenant rate state. The public app still serves health and static assets. Readiness evidence and acceptance gates are recorded in [Phase 02A review](phase-02a-review.md).

| Trusted interface | Integration invariant |
| --- | --- |
| `readTms`, `scanTmsNdr` | Server-bound credential, fixed HTTPS origin, typed result, bounded budget, shared per-key limiter. NDR scan returns incomplete pages honestly. Shipment payment mode is canonical `cod`, `prepaid`, or absent for unsupported values. |
| `createCase`, `getCase` | Tenant-bound shipment and scoped conversation. First shipment admission persists a single seven-minute window. Existing case return shape is maintained. |
| `updateWorkflow` | Expected version and deterministic transition map. Ordinary contacted/collecting updates are blocked after suppression, takeover or cutoff. |
| `proposeAction`, `confirmAction` | Validated candidate, fresh provider eligibility and PIN where relevant, exact scoped confirmation and immutable logical command. RTO requires explicit refusal. Disabled native mutation mode rejects admission. |
| `commandStatus` | Original status, attempts, evidence, next wake, fence and audited `lockReleased` marker. Distinguish OBSERVED from VERIFIED. |
| `suppressShipment`, `takeOver` | Shipment-wide automation fences, proposal invalidation, persistent suppression/human ownership, reconciliation of previously dispatched work. |
| `reviewObserved`, `resolveObserved` | New trusted internal operator RPCs. Require signed actor/tenant grant, exact AWB, command ID, case version, fence, reliable stored evidence reference and encrypted reason for resolution. No public route. |

## Transport, timing and operator invariants

`TMS_MUTATIONS_ENABLED=true` selects native fetch only for the official HTTPS origin. Default disabled. Server-only `OPS_RESOLUTION_KEY` is a separate 32-byte signing secret; a future trusted ops authentication boundary may issue short-lived signed grants after authenticating the human. The synthetic runtime uses an intercepted fetch in place of the network and deliberately exercises the ordinary transport selection. Historical Phase 01F bridge evidence remains separate. Actual native sandbox and deployed connectivity are NOT EVALUATED.

`ACKNOWLEDGE_AND_RETAIN_LOCK` retains the partial unique shipment protection. `AUTHORIZE_LOCK_RELEASE` requires explicit human review of the latest matching independent trusted record within 60 seconds, bound to exact versions and the same operator. New or failed reviews invalidate earlier references, with concurrent reviews fenced. Both resolutions preserve OBSERVED and the encrypted original key, request, attempts, authorization version and evidence. Release atomically persists audit, lock change, proposal invalidation and version increments. It never initiates a write. A later ordinary command needs a new proposal and explicit confirmation; existing STOP, ownership and deadline still apply.

The first case admission fixes `admitted_at + 420000`; equality is expired. New ordinary automated egress rechecks the deadline, consent, ownership, version, lease and reservation. A queued command crossing cutoff is cancelled before dispatch. An already sent request may finish within two seconds; reconciliation GETs run within six-second operation budgets and the durable reconciliation bound (seven-minute command age, with a minimum 45-second tail from dispatch intent). Rate reservations are single-use and valid for 250 ms, with persisted cooldown and rolling 60-second accounting, maximum 30/min/key and default 27. Command leases are 15 seconds. STOP opt-out has a separate synchronization intent and never implies RTO. A new conversation on the same expired AWB cannot reset the cutoff. Future new-NDR admission semantics require a deliberate separate design.

## Boundaries for the next approved phase

- AI interprets minimized and redacted text into validated semantic candidates only. It cannot call the provider or manufacture operator authority, confirmation, refusal, eligibility or receipt evidence.
- Preserve shared deterministic orchestration for the eventual evaluator and customer UI. The evaluator's planned POST `/api/eval/conversations` takes `awb` and `tms_api_key` and returns `conversation_id` plus `messages` containing `text`; POST `/api/eval/conversations/{id}/messages` takes `text` and returns `messages` containing `text`. Keep these contracts for the separately approved route implementation.
- Retain provider response truthfulness. Actual address/payment/RTO/opt-out write effects, receipt identity and retention remain unverified beyond prior historical evidence. No AI, UI, voice, messaging, evaluator, model benchmarking, deployment or submission work was done in Phase 02A.
- Required test baseline is 84 historical Vitest cases plus 18 added Phase 02A cases (102 total), historical Wrangler migration/restart sessions, native synthetic operator/cutoff/reservation scenarios and the synthetic private probe. Complete Git ancestry is required. Branch coverage remains NOT EVALUATED. Distribution/license compliance remains PARTIAL.

Wait for owner external review and specific Phase 02B approval. No later phase is authorized by this handoff.
