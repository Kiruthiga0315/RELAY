# RELAY Phase 02F.2c synthetic write-back guard

## Implemented scope

The isolated Workerd fixture drives the existing authenticated customer channel, deterministic conversation, command journal, SQLite storage and alarm scheduler. One accepted customer confirmation consumes the current proposal and adopts the command ID and idempotency key from the approved synthetic grant. A raw coordinator turn, proposal or confirmation cannot stand in for the authenticated customer channel in guarded mode. The normal Worker has no route or configuration that constructs the guard. The fixture injects the only fetch implementation available to it and installs a deny-all Workerd outbound service. The accepted native read-only runner and its authorization artifacts are unchanged. [Feasibility](phase-02f2c-feasibility.md) · [Design review](phase-02f2c-security-review.md)

The synthetic grant binds runtime audience, tenant identity, credential fingerprint, AWB, appointment date and slot, command ID, idempotency key, exact body digest and byte length, fixed origin, expiry and the eight-start plan. The guard checks the prepared method, canonical path and query, header set, exact credential and request bytes. Both same-origin and cross-origin redirects stop the run without following `Location`. The journal's dispatch intent and unique POST charge commit in the same transaction. The guard waits for storage sync and checks the active fence, current authorization, suppression, ownership, deadline, cooldown and reservation freshness before invoking the intercept. The scoped transport has no automatic retry. [Grant](../worker/commands/synthetic-write-grant.ts) · [Guard](../worker/commands/synthetic-write.ts) · [Journal integration](../worker/commands/journal.ts)

A 2xx write response is pending until read-back. The guard discards the write body. A timeout or other ambiguous dispatch preserves the command and its spent POST slot. Only bounded independent GETs can reconcile the result. A matching appointment is **OBSERVED**, with the shipment lock retained. The guard ignores undocumented timeline attribution, so a keyed timeline entry cannot produce **VERIFIED**. Conflicting evidence routes to human review. STOP and takeover prevent an ordinary start when committed before fetch and remain in force if a prior request requires internal reconciliation. The read-back evidence and journal outcome commit together under the active fence. An interrupted Worker can restore the wake-up from the durable lease without recreating a POST slot. N30 remains PARTIAL. [Response wording](../worker/conversation/responses.ts) · [Read-only evidence](phase-02f2e-review.md) · [Timeline contract](phase-02f2f-review.md)

## Synthetic verification matrix

The Workerd fixture checks exact wire inputs in the intercept and inspects durable state separately. The lifecycle uses SQLite transactions and alarms. Process restart opens the same fixture database. Fault injection tests cover control-flow and transaction failure around the boundaries. They do not emulate physical storage failure.

| Case | Test coverage |
| --- | --- |
| S01 | Authenticated confirmation, exact ordered wire requests, one POST, pending status, independent GET, truthful OBSERVED and retained lock. |
| S02 | Missing or mismatched approval, old purpose, altered origin, AWB, credential fingerprint, tenant, audience, payload digest and length, expiry and cap. Reopening the existing store under a different runtime audience permits zero starts. |
| S03 | Exact key, ID and immutable body checks, wrong date and slot, rejected and stale proposal, concurrent duplicate confirmation with one durable command. |
| S04 | Alternate endpoint, origin, credential, shipment, query, method, content type and header. Redirect mode rejected. Same-origin and cross-origin 3xx do not produce a follow-up request. |
| S05 | No POST out of order. Admission denies missing or foreign identity, opt-out and ineligibility. NDR denies duplicate, conflicting and foreign rows and extra pages. Preflight denies missing or populated appointment. |
| S06 | Alarm callers race for the final read-back slot. The eighth start is charged once. The ninth and later requests cannot start, including after restart. |
| S07 | Timeout after simulated acceptance. Direct second POST attempts are denied before and after the timeout and after OBSERVED. |
| S08 | Delayed visibility resolves on the third independent read. A permanently absent effect uses the same maximum budget and ends in human review. |
| S09 | 429, 5xx, network loss and stale rate reservation. Cooldown deferral consumes no new start. A later read uses its own slot. |
| S10 | Interrupt before charge, at the sync boundary, after intercept and during result projection. Process restart after POST charge with no invocation. Rollback leaves no partial observation and no second POST. |
| S11 | Expiry before admission and after charge, exact expiry, clock regression, stale lease, STOP and takeover before fetch and after invocation. Existing suppression and ownership are preserved. |
| S12 | Conflicting appointment and late POST and GET responses. Unknown timeline fields and key echoes supply no attribution. A late result cannot overwrite OBSERVED. |
| S13 | Outbound service denies escapes. Raw turn, generic read, replay and tampered or wrong-scope customer requests are denied. Authenticated confirmation through the real customer channel succeeds. Output scans enforce the fixture privacy boundary. |

## Request accounting

| Path | Durable starts consumed | Invocations recorded | Intercepted requests | Intercepted POSTs | Outcome |
| --- | ---: | ---: | ---: | ---: | --- |
| Happy path | 6 | 6 | 6 | 1 | OBSERVED |
| Eighth-slot race and restart | 8 | 8 | 8 | 1 | OBSERVED, ninth start denied |
| Timeout after acceptance and duplicate POST probes | 6 | 6 | 6 | 1 | WRITE_UNCERTAIN, then OBSERVED |
| Delayed visibility or exhaustion | 8 | 8 | 8 | 1 | OBSERVED or human review |
| Restart from charged POST before invocation | 8 | 7 | 7 | 0 | Human review |
| Interruption after intercept before invocation record | 5 | 4 | 5 | 1 | Human review |
| STOP or takeover after charge before invoke | 5 | 4 | 4 | 0 | Human review |

The normal sequence uses four pre-write GETs, one POST and one independent GET. Two further read-back slots are available only within the approved reconciliation window and grant expiry. A durable charge is counted even if no invocation can be established. The intercept log is independent of the invocation record and does not repair an ambiguous journal entry.

## Regression results

The six commands ran sequentially on the final implementation. The synthetic guard passed all 13 scenario groups across 57 accounting traces, with a maximum of eight charged starts and one intercepted POST per run. The deny-all outbound service received zero calls.

| Command | Exit | Result |
| --- | ---: | --- |
| `npm run typecheck` | 0 | Application, Worker and tools TypeScript checks passed. |
| `npm run lint` | 0 | Zero warnings or errors. |
| `npm test` | 0 | 363 tests passed in 11 files. |
| `npm run build` | 0 | TypeScript and Vite build passed. |
| `npm run test:runtime` | 0 | Existing local runtime suites and historical migrations through v6 passed. All 69 read-only runner and 38 activation cases passed, along with the new synthetic write suite. The runtime privacy scan passed and the local sessions shut down. |
| `git diff --check` | 0 | Working diff whitespace check passed. New files were checked separately because they are untracked. |

## Independent review

A fresh-context reviewer traced all provider-capable entry points and tested the design against the source and fixture assertions. The initial review identified loss of eligible reconciliation after an in-flight STOP or takeover, a direct test path around the alarm lease, stale or split result persistence, raw confirmation, and expiry that could reopen after clock rollback. Follow-up review also found that an installed grant needed to recheck runtime audience when its SQLite store was reopened. The implementation now uses separate pre-invocation and result gates, alarm-driven races, a fenced transaction for read-back and journal outcome, authenticated customer turns, durable expiry, and audience checks on load and egress. The reviewer found no remaining source-review blocker for synthetic owner review. Runtime and provider behavior were outside that read-only disposition.

## Privacy and preserved evidence

The test controls, credentials, AWBs, and all provider observations are synthetic. The fixture output checks exclude the credential, authorization and idempotency values, tenant and runtime bindings, body digest, raw provider fields and unknown timeline identifiers. Accounting contains operation labels, ordinals, counts and sanitized states. The real owner-private ledger and credentials were neither loaded nor altered. No live approval receipt was created. No provider requests, shipment mutations, provisioning, hosted inference, deployment, staging, commits or pushes occurred.

The authoritative v2 SHA-256 is `6a8e57bdec38b6287788b12dbb212c2de7950f5d895dd12a37a7fda025d4f2fd`. The accepted Phase 02F.2b, 02F.2d and 02F.2e archive digests matched their review records. The application schema stays v6 and the evaluator stays disabled by default. The four required migration ancestors remain reachable from `main` at `c48f2d26e517e0f13d1dfc4ccf3e53721e19a1a0`. Dependency manifests and production Wrangler configuration are unchanged. [Historical Stage B](phase-02f2b-review.md) · [Bounded projection](phase-02f2d-review.md) · [Fresh evidence](phase-02f2e-review.md)

## Exact changed-file inventory

| Change | Files |
| --- | --- |
| Added | `docs/phase-02f2c-implementation-review.md`, `tests/runtime/synthetic-write.ts`, `tests/runtime/synthetic-write-worker.ts`, `worker/commands/synthetic-write-grant.ts`, `worker/commands/synthetic-write.ts` |
| Modified | `tests/runtime/run.ts`, `tsconfig.tools.json`, `tsconfig.worker.json`, `worker/commands/journal.ts`, `worker/tenant/coordinator.ts`, `worker/tms/transport.ts` |

## Scope limits

This work demonstrates the isolated synthetic control path and its recovery behavior. It does not establish provider write acceptance, receipt semantics, native provider cache freshness, idempotency retention, or protection against copying an arbitrary storage snapshot with the same runtime secrets. Any live write path requires distinct implementation, evidence and owner authorization. No live activation exists in this checkpoint.
