# RELAY Phase 02D review

**Verdict: COMPLETE within the authorized synthetic implementation scope. Phase 02E readiness: CONDITIONALLY READY for owner-approved synthetic work.** Production or organizer use still requires approval of the pending response policy and verification of bearer-path logging controls. Phase 02E has not started.

## Checkpoint and contract

Phase 02D starts from clean local `main` at `fdee9cea2b930c284ab3721e3892936ac3d7668a`, parent `e071a6155018aa7d88c1c45b6c48c3fc85a4411d`, three commits ahead of the local `origin/main` tracker. The authoritative v2 SHA-256 remains `6a8e57bdec38b6287788b12dbb212c2de7950f5d895dd12a37a7fda025d4f2fd`. The owner-accepted Phase 02C audit and consent addendum matched their recorded digests. Four required migration ancestors remain reachable.

The registered dashboard states that the initializer reads the shipment's NDR with the given key and that the message reply follows any required TMS write-back. It specifies the following successful response shapes. It does not specify an error envelope, numeric timeout, retry key, or minimum size for the messages array. No conflict with suppression was identified.

| Method and path | Request JSON | Successful response JSON |
| --- | --- | --- |
| POST `/api/eval/conversations` | `{"awb":"<sandbox AWB>","tms_api_key":"<judge key>"}` | `{"conversation_id":"<opaque handle>","messages":[{"text":"<opening>"}]}` |
| POST `/api/eval/conversations/{id}/messages` | `{"text":"<customer text>"}` | `{"messages":[{"text":"<reply>"}]}` |

The application accepts JSON without additional login, cookies, authorization header or caller-supplied routing metadata. Blank or extra fields, non-object JSON, invalid shipment segments and oversized messages are rejected. The AWB uses the existing TMS path validation. An absent content type is accepted with valid JSON. If specified, it must be `application/json` with optional parameters. Unsupported encodings are rejected. Client message text is limited to 1,024 UTF-16 code units and body streaming is limited to 8,192 bytes and two seconds. A large Content-Length is rejected early, and the streaming limit also applies when it is absent. JSON decoding rejects invalid UTF-8 and parses data without executing it.

`EVAL_ENABLED` must be exactly `true` in trusted Worker and tenant configuration. Missing or malformed flags fail closed. Checked-in Wrangler configuration explicitly sets it to `false`; it also disables Workers Observability by configuration. Local synthetic tests use only loopback and intercepted provider traffic. Private materials and secrets stay outside tracked content. Health and static routing are unchanged. The existing native mutation flag, fixed origin and journal remain independently authoritative.

## Identity, persistence and threat model

Initialization uses the existing `resolveTenant` path. The supplied key selects the HMAC-derived tenant and is stored through the existing encrypted credential envelope. A key that fits the syntax still must pass provider-backed shipment and NDR admission. A rejected key or inaccessible shipment produces a safe failure shared with other provider-unavailable cases. No fallback credential is used.

The returned capability is a version, random nonce and authenticated ciphertext from the existing AES-GCM credential helper. The evaluator uses its own associated-data purpose and encrypts only tenant identity and internal conversation UUID. It includes neither AWB nor key, and plaintext tenant routing is absent. Authentication and strict decoded validation precede routing. The tenant checks the exact persisted handle for its conversation. The opaque handle functions as a bearer credential only for evaluator messages. A stolen valid handle has that same limited access. It grants no operator capability and cannot authenticate the customer-channel or private operations surfaces.

A single evaluator record per conversation in the existing tenant Durable Object SQLite KV stores the sealed handle, expiry, last exposed logical prompt and proposal, challenge policy, and interrupted turn marker. It stores no raw customer text. Duplicate initialization reuses the handle and current logical opening only while opening is still permitted. Admission and the original seven-minute deadline stay under the orchestrator. The handle expires seven minutes after the original recovery deadline to allow access to near-term reconciliation. Reinitialization after capability expiry cannot reset admission. There is no public revocation endpoint. STOP and human takeover immediately fence customer-facing content. The existing encryption key is required across restart. Rotation invalidates existing handles and must account for the separate credential and command-envelope rotation requirements.

The application never emits evaluator paths or bodies through an application logger. Responses are no-store and no-referrer. Operator and internal state endpoints are absent. Suppressed and human-owned sessions return an empty message array. Internal silence records are not pushed as customer messages. An already-dispatched write can still be reconciled after STOP or takeover. A response finalized before a later concurrent STOP cannot be recalled from the transport. Proxies, Wrangler logging, edge request logs and Worker logging settings must keep bearer paths and response bodies private before release. Local verification does not establish deployed logging behavior. Per-tenant TMS rate limits, bounded bodies and per-conversation mutual exclusion limit application work. Many distinct attempted keys can still create pressure before provider rejection. Production admission policy and edge request limiting require release verification.

## Turn identity, response exposure and retries

The tenant creates an opaque internal turn UUID and uses the current authorized revision. It binds a confirmation only to a live prompt matched by proposal ID and durable logical response ID. Correcting an addressed field, date or slot, rejecting and later proposing again, or starting a later authorized action can replace the old proposal. The first eligible, exposed offer accepts the existing bare affirmative. An offer after a replacement, known stale or overlapping affirmative, or interrupted exposure displays a random proposal-specific `CONFIRM <code>` instruction within the existing text field. The exact code is translated into an existing structured confirmation for the exact exposed proposal. It carries no authority outside that proposal. Bare or outdated affirmative responses cannot authorize a replacement. Non-confirmation text, including repeated identical text, remains available to the shared orchestrator.

An HTTP writer can record that it is returning a prompt, but the request shape provides no evidence of client receipt. A delayed request that first reaches the server after a prompt has been exposed can look identical to a newly intended bare reply. The adapter does not claim exactly-once delivery or arbitrary retry recognition. A local interrupted marker causes the next request to retrieve authoritative status or re-expose an eligible prompt, or to receive a 409. It does not replay the interrupted input. Ordinary requests for the same conversation are fenced while work is active. STOP and explicit voice revocation use the same deterministic recognition as the shared orchestrator and bypass that wait. Other conversations do not share that lock.

## Response timing and errors

The Worker uses a local 15-second outer request cap and the existing provider read limits. It never reads provider state directly. For a newly admitted or pending ordinary command, the tenant waits at most 1,800 ms for status, polling the existing SQLite-backed recovery snapshot at 100 ms intervals. This uses a local clock and a bounded wait, without issuing another provider GET. Disconnect or outer timeout ends the HTTP wait. An admitted command and its alarm remain durable. Existing independent read-back controls success language. A match without attributable evidence remains OBSERVED. READY or DISPATCHING still says processing, RESPONSE_UNVERIFIED says verification is pending, WRITE_UNCERTAIN reports uncertainty, and cancellation and escalation retain their existing status copy. Synthetic timings do not establish live latency or scoring.

| HTTP status | Meaning |
| --- | --- |
| 400 | Invalid request or body data |
| 404 | Disabled evaluator or invalid, expired or unknown capability |
| 405 | Unsupported method on the exact endpoint when enabled |
| 408 | Body read budget elapsed |
| 409 | Busy, stale, or interrupted ordinary turn |
| 413 | Body too large |
| 415 | Unsupported content type or encoding |
| 422 | Shipment fails recovery admission |
| 502 | Typed provider unavailable, rejected key, inaccessible shipment, rate limit or upstream failure at admission |
| 503 | Sanitized service/configuration failure |
| 504 | Local HTTP response budget elapsed |

These statuses and an empty successful messages array for suppressed output are local implementation choices. Organizer error, timeout and scoring behavior remain unevaluated. Pending response semantics and the replacement-confirmation trade-off require owner review before actual evaluator release.

## Retained limits and Phase 02E

C28 and C58 remain owner-accepted PARTIAL. The official contract does not provide an approved returned payment-link field. Prepaid mode is independently verified separately from payment completion, and unsupported links stay withheld. Voice preference recording remains separate from call authority. Repeated-NDR admission stays deferred to Phase 02F. Phase 02B's open P2 remains at 21/37 intent, 9/13 date and 9/13 slot matches, zero model invocations and 16 structurally unreachable intent misses. The December 24 incremental utility and privacy gate remains mandatory.

Organizer evaluator compatibility, organizer scoring and timeout, native sandbox and deployed connectivity, hosted accuracy, incremental utility, latency and quota, private pilot outcomes, fluent-speaker review, branch coverage and comprehensive distribution/license compliance are NOT EVALUATED. The Phase 02E handoff describes a stronger customer-channel protocol without changing the registered evaluator shape.

## Synthetic evidence and regression

The evaluator run captured 26 named workflow snapshots and 97 timed HTTP samples within those workflows, plus strict contract, unknown-handle and tenant-substitution controls. The sampled local responses took 6–1,852 ms. English reattempt confirmation took 212 ms. The intentional pending response before restart took 1,818 ms and initially had zero POSTs. Both the queued and interrupted in-flight command later reached attributable verification under their original identities and each recorded one exact POST. Rates and timings are synthetic.

The 26 snapshots recorded 83 shipment GETs, 26 NDR GETs, three PIN GETs and 15 POST attempts. The two restart checks captured two additional POSTs outside those snapshots. The counters are recorded per scenario and do not include unrelated historical regression sessions. Delay and retry tests only used the existing transport and journal.

| Check | Baseline result | Final result |
| --- | --- | --- |
| `npm run typecheck` | Exit 0 | Exit 0 |
| `npm run lint` | Exit 0 | Exit 0 |
| `npm test` | 336 passing | 348 passing, including all 336 accepted cases |
| `npm run build` | Exit 0 | Exit 0 |
| `npm run test:runtime` | 14 Wrangler sessions and private synthetic probe | 17 Wrangler sessions and private synthetic probe |
| `git diff --check` | Exit 0 | Exit 0, with additions checked separately |
| `npm audit --json --fetch-retries=0` | — | Zero reported vulnerabilities at the advisory-check time |

Schema remains v6. The existing populated migration, rollback, replay, OBSERVED and consent evidence passed. The three evaluator sessions exercised the malformed flag, enabled operation, and restart after a controlled process kill. All 35 historical workflow scenarios and 10 consent cases remained passing. Hosted inference, live provider requests, real evaluator calls, voice calls, outreach, deployments and additional spending were zero.

## Changed files

Modified `README.md`, `docs/ai-usage.md`, `docs/command-lifecycle.md`, `docs/requirements-traceability.md`, `docs/verification.md`, `tests/runtime/commands.ts`, `tests/runtime/fixture.ts`, `tests/runtime/run.ts`, `tests/unit/health.test.ts`, `tsconfig.tools.json`, `tsconfig.worker.json`, `worker/app.ts`, `worker/tenant/coordinator.ts` and `wrangler.jsonc`.

Added `docs/phase-02d-review.md`, `docs/phase-02e-handoff.md`, `tests/runtime/evaluator.ts`, `tests/unit/evaluator.test.ts`, `worker/evaluator/handle.ts`, `worker/evaluator/routes.ts` and `worker/evaluator/session.ts`. All changes are local and unstaged.

## Independent read-only review

An independent reviewer reproduced and retested the following issues on synthetic local ports. The review made no tracked edits and used no external services.

| Finding | Severity | Correction and retest |
| --- | --- | --- |
| A busy affirmative could be retried as a bare confirmation of an offer it had overlapped. | P1 | The active session records that overlap durably and requires the exact code at first exposure. The retry was never bound to the hidden proposal. Local HTTP also tested this while an address PIN lookup was pending. |
| A prompt could expire without changing the workflow revision between processing and response. | P1 | Every prompt is rechecked against the current snapshot, exact proposal and live expiry. The independent time-only expiry probe returned no stale prompt. |
| Some plain evaluator response objects lacked cache-control. | P1 | Set no-store and no-referrer on the finalized enabled response. The independent gate, unsupported-media and success probes all verified no-store. |
| The adapter muted the one-time polite closure on the first abuse turn. | P2 | Return the exact same-turn closure only while current contact, owner and revisions still match. Later replies remain muted. Independent and HTTP tests retested this behavior. |

The review also checked ciphertext binding, local-only credential handling, bounded polling and suppression during a pending response. No confirmed P0/P1 remained in the reviewed scope. Bearer possession, transport retry ambiguity without a caller identity, and production logging obligations remain documented constraints.

## Skills applied

Installed paths are relative to `~/.codex/skills`.

| Skill path | Application |
| --- | --- |
| `using-agent-skills/SKILL.md` | Locate and select applicable installed workflows |
| `context-engineering/SKILL.md` | Pass only trusted turn, proposal and tenant context |
| `constraint-driven-development/SKILL.md` | Preserve accepted zero-budget and phase boundaries |
| `architecture-review/SKILL.md` | Keep authority in the existing tenant coordinator and journal |
| `source-driven-development/SKILL.md` | Confirm registered route JSON and prioritize official source |
| `api-contract-checker/SKILL.md` | Exact JSON shapes and distinguish unspecified status behavior |
| `test-driven-development/SKILL.md` | Red evaluator contract and authentication tests before implementation |
| `incremental-implementation/SKILL.md` | Add the gate, handle, adapter and targeted regressions in separate increments |
| `security-and-hardening/SKILL.md` | Protect credentials, capability paths and response bodies |
| `threat-modeling/SKILL.md` | Examine cross-tenant access, retries, suppression and logging exposure |
| `doubt-driven-development/SKILL.md` | Distinguish verified, pending and OBSERVED, and local from external evidence |
| `code-review-and-quality/SKILL.md` | Independent reproduction and retest of concrete findings |
| `documentation-and-adrs/SKILL.md` | Record trade-offs and future channel boundary |
| `verification-before-completion/SKILL.md` | Retain actual commands, exit codes, test identities and archive digests |
| `systematic-debugging/SKILL.md` | Fix response header finalization and distinguish actual recovery lease from the test deadline |

## Acceptance matrix

The runtime HTTP evidence is in `tests/runtime/evaluator.ts` and the archived synthetic evidence. Fixture-only checks reach the same tenant coordinator with controlled outcomes.

| ID | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| D01 | Approved baseline | PASS | Clean Phase 02C SHA and parent, original 336 tests, 14 runtime sessions and private probe rerun. |
| D02 | Authoritative v2 unchanged | PASS | SHA-256 matched before and after. |
| D03 | Migration ancestry | PASS | All four ancestor checks passed. |
| D04 | Relevant skills | PASS | Listed installed paths and application above. |
| D05 | Exact initialization route | PASS | Loopback POST initialization cases. |
| D06 | Exact message route | PASS | Loopback POST message cases. |
| D07 | Exact initialization response | PASS | HTTP test checks only conversation_id and text messages. |
| D08 | Exact message response | PASS | HTTP test checks only messages and its text entries, including empty suppression. |
| D09 | No extra login or fields | PASS | HTTP cases use no cookie, login, message identity, proposal ID or authorization header. |
| D10 | Disabled by default | PASS | Checked-in false, default Worker, malformed runtime flag and disabled unit cases. |
| D11 | Disabled route has no side effects | PASS | Getter spy and independent zero tenant-lookup check. |
| D12 | Strict initialization | PASS | Malformed, missing, wrong-type, extra-field and invalid media controls. |
| D13 | Strict message validation | PASS | Empty, wrong-type, missing, overlength and injected metadata controls. |
| D14 | Bounded bodies | PASS | Known-length and chunked oversize return 413. |
| D15 | Judge credential binding | PASS | Two keys same AWB, provider rejects invalid key, command applies only to the bound tenant. |
| D16 | Encrypted credential persistence | PASS | Existing encrypted binding path and persisted-state marker scans. |
| D17 | No credential leakage | PASS | Exact response and local credential-marker assertions. |
| D18 | Unseen AWB | PASS | Named synthetic evaluator shipments initialized under new tenant keys without prior admission. |
| D19 | Eligibility | PASS | Unknown and opted-out cases fail, exact typed scoped admission is reused. |
| D20 | Opaque conversation handle | PASS | Randomized sealed handle with strict authenticated decode. |
| D21 | Exact tenant routing | PASS | Same AWB under two credentials yields independently scoped effects. |
| D22 | Tampered handle rejection | PASS | Modified ciphertext and malformed handle rejected. |
| D23 | Cross-tenant isolation | PASS | Tenant key substitution rejected and other tenant receives no POST. |
| D24 | Restart-safe resolution | PASS | Same handle resolves commands before and after local process kill. |
| D25 | Duplicate initialization | PASS | Identical handle and opening, original deadline. |
| D26 | Original deadline | PASS | Duplicate initialization and restart comparison. |
| D27 | Shared orchestration | PASS | Coordinator adapter delegates to startRecovery, processRecoveryTurn and getRecovery. |
| D28 | Trusted message identity | PASS | Server-generated UUID per admitted request. |
| D29 | Exposed proposal binding | PASS | Hidden proposal requires displayed code and does not dispatch. |
| D30 | Stale revision | PASS | Shared checks, independent time-only expiry and HTTP old-affirmative fences. |
| D31 | Concurrent confirmation | PASS | Overlapping HTTP attempts, single authorized provider POST. |
| D32 | Replacement proposal | PASS | Hinglish reattempt, old code and bare affirmative blocked. |
| D33 | Retry limitation documented | PASS | Bare-affirmative and transport receipt indistinguishability documented above. |
| D34 | Ambiguous affirmative mitigation | PASS | Busy-first address overlap, hidden proposal and replacement safeguards. |
| D35 | Legitimate repeated text | PASS | Repeated morning slot after rejection creates a new coded proposal. |
| D36 | Interrupted recovery | PASS | Seeded marker and actual process-kill interruption recover current status. |
| D37 | Bounded response | PASS | Local 1,800 ms pending test and independent fake-clock polling. |
| D38 | Independent reconciliation | PASS | Attributed GET read-back, lost in-flight control and rate deferral. |
| D39 | Truthful verified | PASS | English, Hindi, Tamil, address, prepaid and refusal HTTP outcomes. |
| D40 | Truthful pending | PASS | Queued, timeout and 429 fixtures return pending or review status. |
| D41 | OBSERVED distinction | PASS | Matching provider state without attribution returns observed wording. |
| D42 | No blind mutation replay | PASS | Timeout and process-kill single-POST evidence. |
| D43 | Reattempt | PASS | Date/slot, invalid date, scoped confirmation and exact payload. |
| D44 | Address | PASS | Missing fields, invalid PIN and exact confirmed complete address. |
| D45 | Prepaid | PASS | COD to prepaid and already-prepaid cases. |
| D46 | No unsupported link | PASS | Synthetic body link discarded, no URL in customer output. |
| D47 | No false payment completion | PASS | Verified prepaid mode explicitly leaves payment unconfirmed. |
| D48 | Confirmed RTO | PASS | Explicit refusal, scoped confirmation and exact authorized reason payload. |
| D49 | Not-ordered | PASS | Separate human dispute, zero writes. |
| D50 | STOP | PASS | Verified opt-out only, pending ordinary command cancellation, empty output. |
| D51 | Voice consent | PASS | Explicit permission, voice-only revocation and later global suppression. |
| D52 | Takeover | PASS | Queued confirmation race leaves no automated reply or ordinary write. |
| D53 | Reminder and escalation | PASS | Logical reminder and closure in real alarm fixture, no unsolicited silence output. |
| D54 | Safe errors | PASS | Fixed sanitized categories at validation, missing handle, rejected key and conflict. |
| D55 | No operator metadata or authority | PASS | Exact success shapes and dispatch only through bounded tenant RPCs. |
| D56 | Local sensitive-log audit | PASS | No synthetic key or full handle in checked local outputs. Production edge logging remains unevaluated. |
| D57 | Actual synthetic HTTP tests | PASS | Worker HTTP through Wrangler into the real orchestration and synthetic provider. |
| D58 | Payload and request counts | PASS | Digest comparisons for reattempt, address, prepaid, refusal and opt-out; captured request counters. |
| D59 | Baseline tests preserved | PASS | Multiset test identity comparison matches all 336 accepted cases. |
| D60 | New tests | PASS | Added gate, handle and HTTP scenarios passed. |
| D61 | Six regression checks | PASS | Fresh typecheck, lint, test, build, runtime and diff outputs. |
| D62 | Historical runtime | PASS | Fourteen original sessions and synthetic private probe preserved. |
| D63 | New migration verification | NOT APPLICABLE | No schema or namespace migration. Populated v5 to v6 and rollback still pass. |
| D64 | No confirmed P0/P1 | PASS | Independent reproductions and corrective retests above. |
| D65 | Zero additional expenditure | PASS | Local tools and free dependency advisory check. |
| D66 | No live TMS or inference | PASS | Controlled synthetic fixture transport and default local interpreter. |
| D67 | No actual evaluator execution | PASS | Only loopback HTTP fixture execution. |
| D68 | Deferred limitations preserved | PASS | C28/C58, Phase 02B utility gate, Phase 02F admission and release limits retained. |
| D69 | Phase boundaries | PASS | No later customer frontend, operations, voice or deployment changes. |
| D70 | Phase 02E handoff | PASS | Shared interface, customer authority, identity and delivery guidance documented. |

Acceptance totals are **69 PASS, 0 FAIL, 0 PARTIAL, 0 NOT EVALUATED, 1 NOT APPLICABLE** within D01–D70. External and production evaluations are listed separately above.

## Owner acceptance addendum for the local checkpoint

The owner accepted Phase 02D as complete for synthetic integration with 69 PASS and one NOT APPLICABLE within D01–D70. The accepted surface, disabled-by-default gate, encrypted tenant and bearer routing, schema v6 KV state, turn identity and exposed-proposal safeguards, interrupted-turn recovery, 15-second HTTP cap, 1,800 ms journal polling budget, truthful outcomes, empty suppression replies and sanitized errors are unchanged. Phase 02E is approved for synthetic customer-channel development after this checkpoint is verified. This addendum records the decision separately from the unchanged Phase 02D audit archive.

- Organizer compatibility, scoring and actual timeout remain **NOT EVALUATED**. Verify replacement confirmation-code compatibility, pending-response scoring and empty suppression-response compatibility before release.
- Verify deployed bearer-path and response-body logging privacy, production admission and resource-exhaustion protections before release. A stolen valid bearer handle retains scoped access until expiry. The transport cannot always distinguish retries from intentional repeated input.
- Native sandbox and deployed connectivity, hosted model accuracy, latency and quota, private pilot outcomes and fluent-speaker review remain **NOT EVALUATED**.
- C28 and C58 remain owner-accepted **PARTIAL**. Continue withholding unsupported links and reporting verified prepaid mode separately from payment completion. Voice consent remains distinct from call authority.
- The Phase 02B P2 AI utility limitation remains open. The December 24 incremental utility and privacy gate remains mandatory. Repeated-NDR admission remains deferred to Phase 02F.
