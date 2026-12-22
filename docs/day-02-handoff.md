# Day 02 handoff

**Status** · Conditionally ready, pending owner review of the Day 01 freeze. This is an integration contract for future work.

## Approved foundation

The repository is one TypeScript project. The Phase 01F checkpoint is `e7d9741ffb518bbbdc08711fb55d5e630d17d15c` on main. Application schema v4 uses a SQLite-backed Durable Object per credential-derived tenant. Wrangler migration tag v1 creates the SQLite class. The React/Vite frontend is a landing foundation. Hono serves the health route and static assets. The normal Worker has no public mutation or evaluator route.

| Module | Existing responsibility and integration surface |
| --- | --- |
| [worker/index.ts](../worker/index.ts), [worker/app.ts](../worker/app.ts) | Worker entry point and health endpoint. |
| [worker/tenant/identity.ts](../worker/tenant/identity.ts), [credentials.ts](../worker/tenant/credentials.ts) | `resolveTenant(env, credential)` uses purpose-tagged HMAC identity and authenticated encryption. Keep tenant routing server-side. |
| [worker/tenant/coordinator.ts](../worker/tenant/coordinator.ts) | Trusted RPCs `readTms`, `scanTmsNdr`, `createCase`, `getCase`, `updateWorkflow`, `proposeAction`, `confirmAction`, `commandStatus`, `suppressShipment`, `takeOver`. |
| [worker/tms/contracts.ts](../worker/tms/contracts.ts) | `ReadRequest`, `ReadResponses`, `MutationInput`, `PreparedMutation`, date validation and serialization. `TmsResult<T>` from [errors.ts](../worker/tms/errors.ts) carries a discriminated success/failure and optional retry timestamp. |
| [worker/tms/client.ts](../worker/tms/client.ts), [transport.ts](../worker/tms/transport.ts), [rate-limit.ts](../worker/tms/rate-limit.ts) | Authenticated read operations, pagination, bounded retries, per-key SQLite reservations and cooldown. |
| [worker/commands/policy.ts](../worker/commands/policy.ts), [journal.ts](../worker/commands/journal.ts), [mutation.ts](../worker/commands/mutation.ts) | Deterministic transition/eligibility/reconciliation predicates, durable proposals and commands, authorization and narrow transport. |
| [worker/tenant/schema.ts](../worker/tenant/schema.ts) | Schema v4. Preserve the encrypted v3 command data, immutable authorized version, mutable projection cursor, jobs, cooldown and leases. |
| [scripts/sandbox-probe.ts](../scripts/sandbox-probe.ts), [tests/runtime/sandbox-worker.ts](../tests/runtime/sandbox-worker.ts) | Local Phase 01F test mechanism. Production integration needs a separately approved native transport design. |

## Consuming domain state

The workflow union includes NEW, CONTACTED, COLLECTING, AWAITING_CONFIRMATION, COMMITTING, WRITE_UNCERTAIN, VERIFIED_RESOLVED, NEEDS_HUMAN, HUMAN_OWNED and closure states CLOSED_NO_REPLY, CLOSED_REFUSAL and CLOSED_ABUSE. Contact is independent (ALLOWED or SUPPRESSED); voice is UNKNOWN, ALLOWED or SUPPRESSED. A case carries its AWB and conversation version. The interpreter may return typed candidates for reattempt, address, paymentMode or RTO. Explicit STOP goes through `suppressShipment`; it is independent of delivery refusal and never authorizes RTO.

Use the coordinator's scoped, versioned proposal and confirmation APIs. Bind confirmation to tenant, AWB, conversation ID, revision and proposal ID. An RTO confirmation requires explicit refusal. Recheck fresh eligibility, PIN evidence where needed and exact IST date/slot. Treat proposed or model-generated fields as candidates. Authorization, policy and durable execution remain deterministic.

A command is admitted atomically before the first POST, with stable logical identity and encrypted exact request and key. READY and DISPATCHING are pending. RESPONSE_UNVERIFIED and WRITE_UNCERTAIN are pending independent read-back. VERIFIED means intended state with attributable receipt. OBSERVED means matching independent state where attribution is absent or insufficient. In the live reattempt, OBSERVED was the correct outcome. NEEDS_HUMAN requires operator review. CANCELLED_BEFORE_DISPATCH records the absence of an authorized write attempt. Preserve these distinctions in customer replies and operations measures. Do not call an observed appointment an attributable verified command or a delivered rescue.

The partial unique index retains the ordinary shipment lock for OBSERVED and unresolved commands. The Day 02 human-resolution contract needs an explicit audited path to settle the lock after reliable evidence. Until the owner defines that path, preserve the lock and avoid fresh commands for the same shipment. No automatic reopening, replay or replacement under ambiguity.

STOP invalidates active proposals, fences undispatched ordinary commands and preserves read-back of prior sends. Human takeover blocks new automation and fences workflow projection. The original authorization version in the command remains immutable. The projection cursor advances with journal workflow changes. Versioned orchestration must consume the current returned version and avoid stale decisions.

The existing `scheduleJob(dedupeKey, dueAt)`, `getJob(id)` and `cancelJob(id)` implement synthetic jobs. The object alarm processes bounded batches and leases. Command scheduling is integrated with that alarm when a transport is configured. Day 02 may implement reminder/polling kinds only under its approved scope. No synthetic-job effect establishes delivery or message-sent evidence.

## Provider contract and Day 02 integration dependencies

| Observation or dependency | Required treatment |
| --- | --- |
| Phase 01F authenticated read and reattempt | The dedicated AWB matched. State was NDR with null appointment and opted_out false, then REATTEMPT_SCHEDULED with exact date/slot. One same-key replay left the two timeline entries unchanged. Evidence is historical Phase 01F. |
| Timeline and attribution | Observed entries have event and at strings without documented stable ID or per-event key. Keep OBSERVED for unsupported attribution; require independent reliable evidence before VERIFIED. |
| Native transport | The controlled probe succeeded with a test-only loopback bridge. Direct local Worker timed out. Exact root cause remains unknown. Verify native transport under separately approved scope before enabling ordinary live mutation. |
| Payment mode | Observed COD is uppercase. The synthetic policy currently recognizes lowercase cod/prepaid. Validate the documented/observed representations and fail closed on unknowns. Test payment-mode write/link and read-back before exposing payment actions. |
| Address and PIN | Require both valid and serviceable from the PIN API, exact PIN binding, and documented address/read-back fields. The address write and its actual effect remain untested. |
| RTO and opt-out | Verify response and independent read-back shapes under separate approvals. Preserve explicit parcel refusal, global contact intent, and appointment independence. |
| Existing appointment and receipt retention | Existing appointment replacement semantics and provider key-retention duration remain unknown. No blind replay or overwrite. |
| Recovery deadline | Seven minutes is a durable scheduling/start cutoff from admission. An in-flight operation may finish after the cutoff within its bounded operation budget. Before wider integration make the exact late-completion semantics explicit. |
| Private probe limits | Resolve grant identity binding, reservation/GET deadline propagation, positive initial egress evidence, scoped/transient pagination and state-directory hardening before evolving the probe or adapting it for ordinary live transport. |

## Evaluator and interpreter requirements

The registered dashboard requires POST `/api/eval/conversations` accepting `{"awb":"<sandbox AWB>","tms_api_key":"<judge key>"}`, returning `{"conversation_id":"<opaque id>","messages":[{"text":"<opening>"}]}`. POST `/api/eval/conversations/{id}/messages` accepts `{"text":"<customer text>"}` and returns `{"messages":[{"text":"<reply>"}]}`. Use the evaluator's key, opaque handles bound to tenant and conversation, and the same deterministic orchestrator as chat. Gate with the approved evaluation setting. Meet the registered response shape and act before replying when possible. Confirm the scorer's expected treatment of truthful pending verification and OBSERVED where receipt attribution is unavailable.

The interpreter should extract minimized, redacted semantics, validate structured candidates and offer conservative fallback. Support EN, HI, Hinglish and TA, reason-specific openings, ambiguity, confirmation corrections, one reminder, STOP and refusal. Keep private inputs out of model requests and logs. No model can dispatch a command. Frontend redesign and evaluator implementation require their own approved phase.

## Evidence and inputs

- Authoritative local v2 at `RELAY_Zero_Budget_Execution_Specification_v2.md (owner-provided local reference)`, SHA-256 `6a8e57bdec38b6287788b12dbb212c2de7950f5d895dd12a37a7fda025d4f2fd`.
- Registered dashboard screenshots, official TMS PDF and private pilot package at `the owner’s private reference directory outside this repository`. Access locally under the owner's scope. The pilot data and screenshots stay private.
- [Phase 01F live evidence](phase-01f-review.md), [Phase 01G findings and readiness](phase-01g-review.md), [verification ledger](verification.md), [TMS contract](tms-contract.md), [command lifecycle](command-lifecycle.md).

Use Node 24.13.0, npm 11.6.2 and pinned dependencies. Keep complete Git ancestors `82a28c7e366ecefcfdb90d4d1c9c06404729362a` and `89144f7b3f20847d8dd8c65a7dd401481d31e508` for the current historical migration harness. The v3 checkpoint is `7dcdb349f229275b3f34954becb212fcf80eb4e4`. Run typecheck, lint, tests, build, runtime and diff check. Preserve all 84 existing tests and six Wrangler sessions plus the synthetic private probe. The Day 01 supplemental migration fixture also exercises populated v3→v4 and rollback. Branch coverage remains unevaluated.

Outstanding owner decisions include final Day 01 approval, the proposed permanent agent policy, Day 02 authorization, further sandbox/hosting/model activity, handling unresolved observed commands, evaluator pending semantics and subsequent publication. The native transport and payment representation dependencies need resolution before wider live mutation functionality.
