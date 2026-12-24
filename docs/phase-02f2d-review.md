# RELAY Phase 02F.2d bounded native evidence projection

## Scope and historical evidence

The starting checkpoint was `main` at `c48f2d26e517e0f13d1dfc4ccf3e53721e19a1a0`, seven commits ahead of local `origin/main`, with the accepted Phase 02F.2b work already unstaged. This change is confined to the isolated verification runner and its tests. The provider client, application schema v6, authorization protocol, request guard, rate limiter, dependency files and default-disabled evaluator remain as reviewed. No actual verification was launched. Both Phase 02F.2b audit archives and the historical review and authorization handoff remain byte-identical. The final Phase 02F.2b archive SHA-256 is `4cd8f93cd8cbdfef9109da77bae3921e045cd053a05049b0f2ba7cbf10bd3d15`.

Phase 02F.2b established authenticated Workerd reads with two HTTP 200 results. Its retained projection establishes that an appointment field and reason field were present and a timeline had one entry. Their values remain unknown for that execution. Earlier Phase 01F observations used a separate shipment and bridge. The evidence in this review is synthetic. [Historical Stage B review](phase-02f2b-review.md) · [Phase 01F evidence](phase-01f-review.md)

## Sources and handling

The official TMS PDF documents shipment status and timeline, an exact AWB filter on the open NDR query, terminal `next_page: null` and the reattempt request date and slots. It provides no returned reason taxonomy, timeline event vocabulary or attribution fields. The shared parser requires nonempty NDR event identity, optional string reason and an array of timeline objects. Phase 01F observed string `event` and `at` fields, a null appointment, and a later appointment object with date and slot. These observations support a narrow local projection and carry no broader provider guarantees. [Contract inventory](tms-contract.md) · [Shared parser](../worker/tms/contracts.ts)

| Operation | Private evidence | Sanitized status |
| --- | --- | --- |
| A01 | Exact identity match as a boolean. Locally recognized status, opt-out and normalized payment mode. Separate missing, null, invalid, withheld and validated appointment states. Keep only a real calendar date and one documented slot. Capture the first 32 timeline entries in response order with total count and truncation flag. Only `event` and `at` are inspected. Retain the actual JSON types and the values only when recognized or validated. | Identity match, recognized status, opt-out, normalized payment, appointment state, timeline count and truncation, allowlisted names and types, and retention state per field. |
| B01 | Terminal page, record count, exact identity-match count, event identity presence, duplicate occurrences of the same event ID and conflicts when a repeated ID differs in AWB or reason. Keep one exact recognized reason code only for a single exact record on a terminal page of the guarded open query. | Counts, terminal-page decision, exact match, event identity presence, duplicate/conflict counts and reason retention state. Public reason classification is unavailable because the official PDF supplies no taxonomy. |

The private reason value allowlist uses the five codes checked against the supplied fixture vocabulary: `ADDRESS_ISSUE`, `COD_NOT_READY`, `CUSTOMER_NOT_REACHABLE`, `CUSTOMER_REFUSED` and `FUTURE_DELIVERY_REQUESTED`. The timeline value allowlist uses the established synthetic fixture tokens `ndr` and `reattempt`. These are privacy limits based on repository evidence. Other strings are recorded as unsupported without their values. Timestamp values require an ISO date and time with seconds, explicit offset or UTC, and at most six fractional digits and 32 characters. Appointment validation checks the date shape and real calendar date, without applying current mutation eligibility to a historical field. A known semantic value is withheld if it equals the active shipment identity or credential. NDR reason also excludes equality with the scoped event identity. No timeline attribution key is allowlisted because the provider contract names none.

Exact values stay in the fixed owner-private verification SQLite store, in additive versioned projection records. The CLI and status path expose the sanitized projection only. Terminal operation state and both observation forms are committed in one transaction. No provider payload, customer field, unknown field name, event identifier, AWB, credential, or authorization capability is added to the projection. Missing or mismatched A01 identity retains no shipment details. B01 ambiguity retains counters without a reason value and still blocks C01. Original observations are read as stored, without backfill or replay.

## N30 recommendation

Keep **N30 PARTIAL** for the historical Phase 02F.2b execution. The implementation is a candidate for separately authorized read-only evidence collection. A future exact A01 and filtered B01 could establish the contract fields that their returned data supports. Unknown codes, missing or invalid fields, truncation and undocumented attribution remain explicit limitations. A future report should time-label the new evidence and preserve the earlier partial record. No mutation phase is required to address N30.

## Independent security review

A fresh-context reviewer compared the working changes against the accepted activation patch and provider contract. The review found that an A01 body with an omitted shipment identifier could still leave a legacy summary. The runner now withholds both observation forms until the returned identity is present and exact. The review also prompted private binding collision checks and independent fixtures for ambiguous B01 rows, legacy-only state and transactional rollback. The revised code review found no remaining P0/P1 or material blocker. Exact reason, date, slot, event type and timestamp values are excluded from command and status output. Production application behavior and the original Phase 02F.2b execution evidence were retained.

The first rollback fixture used a direct SQLite trigger and produced a generic local Workerd error. The corrected fixture throws immediately before the projection write, after the terminal update and legacy observation write within the real transaction. It tests transactional rollback while leaving provider egress simulated. This does not measure SQLite disk failure behavior.

## Exact Phase 02F.2d inventory

| Change | File |
| --- | --- |
| Added | `docs/phase-02f2d-review.md` |
| Added | `tests/unit/native-evidence.test.ts` |
| Added | `verification/evidence.ts` |
| Modified | `tests/runtime/native-activation.ts` |
| Modified | `tests/runtime/native-live-worker.ts` |
| Modified | `verification/ledger.ts` |
| Modified | `verification/runner.ts` |

## Final verification

All six commands passed in sequence. Vitest reported identities through the additional JSON reporter, and the runtime command generated browser evidence in a temporary directory.

| Command | Exit | Evidence |
| --- | ---: | --- |
| `npm run typecheck` | 0 | Application, Worker and tool TypeScript projects |
| `npm run lint` | 0 | Zero lint warnings or errors |
| `npm test` | 0 | 363 passing identities, including all 348 accepted tests and 15 new cases |
| `npm run build` | 0 | Typecheck and Vite asset build |
| `npm run test:runtime` | 0 | All historical and new local synthetic scenarios passed, including migration and rollback |
| `git diff --check` | 0 | Working diff whitespace check |

The runtime preserved 19 historical Wrangler sessions, the separate synthetic sandbox probe, 43 accepted integration cases, 16 browser cases, 72 cutoff assertions, 69 accepted runner cases and 32 accepted activation cases. Six new activation cases added nine synthetic fetches. The test ledger contained exact permitted field values, and status output excluded them after restart. A legacy-only fixture returned its original summaries without backfill or replay. The rollback case recorded the intercepted HTTP 200 and charged B01 invocation. Its terminal step and both B01 evidence records rolled back, and replay and C01 were denied.

The privacy scan compared the seven changed files and sanitized activation trace against 7,596 private corpus values and credential or capability patterns, with zero matches. It also confirmed that exact synthetic projection values were absent from the runtime evidence. Both Phase 02F.2b archives, the historical documentation and the authoritative v2 digest were verified unchanged. All four migration ancestors remain reachable. The Git index is empty.

Zero actual provider requests, provisioning, shipment mutations, hosted inference, deployment, or new live authorization receipts occurred. There were no new dependencies, staging, commits or pushes. Phase 02F.2c and Phase 02G remain unstarted.
