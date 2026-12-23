# Requirements traceability

The owner-supplied registered Build-track dashboard is the competition source. References below name the relevant panel or pilot document. Dates are gates from the v2 plan. Evidence columns describe acceptance checks still needed unless indicated otherwise.

| ID | Official source | Requirement | Planned component and phase | Acceptance evidence | Current status | Dependencies and limitations |
| --- | --- | --- | --- | --- | --- | --- |
| M1 | Dashboard, mandatory items; client brief and kickoff | Two-page discovery note on users, process, scope, metrics and risk | Discovery note, 01B | Source-checked discovery and two-page A4 proof | IMPLEMENTED | Owner submission review pending. |
| M2 | Dashboard, mandatory items; TMS PDF | Sandboxed client with pagination, rate limiting, retries/backoff and idempotent writes | TMS client and journal, Day 01/02 after 01C | Full pagination, per-key load, dropped response and same-key replay tests | PLANNED | Requires tenant runtime and approval for real sandbox checks. |
| M3 | Dashboard, mandatory items; kickoff | Reason-specific, multilingual chat; structured confirmed action; one reminder and polite closure | Shared conversation flow, Day 02–03 | EN, HI, Hinglish and TA runs including missed shipment, incorrect PIN, no reply, refusal and abuse | PLANNED | Needs tenant state and interpreter/fallback tests. |
| M4 | Dashboard, mandatory items; TMS PDF | Execute confirmed TMS writes and preserve per-shipment timeline evidence | Journal and independent reconciliation, Day 02 | Real authorization-to-write-to-verified-timeline trace | PLANNED | Independent read-back schemas and ambiguous effects need verification. |
| M5 | Dashboard, mandatory items; kickoff | Live filters, conversation view, takeover and operational metrics | Operations console, Day 03 | Live queue, takeover race and reproducible metrics | PLANNED | Needs tenant state; rescued deliveries require downstream outcome evidence. |
| M6 | Dashboard, mandatory items; client brief and kickoff | Mask PII; prohibit forbidden promises; honor STOP | Consent, policy, redaction and release checks, Day 02–04 | Suppression, redaction and unauthorized-write regression tests | PLANNED | Policy specified in 01B; runtime enforcement remains untested. |
| G1 | Dashboard, goals; pilot README | Evaluate 300 sample conversations and measure outcome accuracy and recovery cost | Isolated turn-by-turn harness, Day 04 | Scored outcomes and fields, measured cost/latency, safety and held-out variants | PLANNED | Fixtures inspected; agent and live outcome data needed. |
| G2 | Dashboard, goals | Configure tone, allowed actions and languages by brand | Tenant brand config, Day 03–04 | Versioned config tests and universal safety precedence | PLANNED | Requires tenant persistence and policy. |
| B1 | Dashboard, bonus; kickoff | Outbound voice for eligible non-responders | Consent-gated web voice, Day 04 if eligible | Real session, consent and non-response gates, STOP and offline tests | BLOCKED | Organizer confirmation needed for in-app voice eligibility. No paid PSTN planned. |
| B2 | Dashboard, bonus; TMS PDF | Actual PIN serviceability | TMS PIN lookup and validation, Day 02 | Verified serviceable, invalid and unserviceable PINs plus outage cases | PLANNED | HTTP status alone cannot establish serviceability. |
| B3 | Dashboard, bonus | Native Tamil or Hindi replies | Templates and interpreter, Day 03–04 | Native-script end-to-end tests and fluent review | PLANNED | Requires language and script verification. |
| EVAL | Dashboard, evaluation hooks | Exact routes using evaluator-provided key; finish acting before returning reply | Shared orchestrator and evaluation API, Day 02 | Exact-shape test, real fresh tenant and independently verified write | PLANNED | Pending outcome wording should be checked with organizer. |
| ENG | Dashboard, submission and checklist | Public fresh repository, reproducible engineering, live URL and walkthrough | Foundation 01A, Worker verification 01C, release Days 04–05 | Owner-approved publication, incognito smoke, docs, working tests and live endpoint evidence | PARTIAL | Local foundation passes. Repo and app are unpublished. |

## Official scoring and reconciliation

The dashboard checklist shows 100 core points: discovery 10, TMS 15, conversation 20, write-back 15, operations 15, safety 10, engineering 15. The FAQ describes up to 30 bonus points with scoring capped at 100, and Round 2 weighted 50% live project and 50% AI walkthrough, ranked within level. No per-bonus allocation is established. Registered submission closes **27 December 2026 at 11:59 PM IST**. The live link is required through **31 January 2027**.

| Sources and section | Difference | Operational impact and proposed resolution | Owner approval |
| --- | --- | --- | --- |
| Registered FAQ, scoring vs v2 §2 rubric | FAQ specifies an overall cap; v2 lists a bonus row without the cap | Use the FAQ wording and prioritize mandatory evidence. Avoid a claim of a 130-point score. | No |
| Registered deadline panel vs v2 §2 earlier public-rules note | Dashboard says 27 December. v2 preserves an earlier possible public date of 26 December and a 26 December internal cutoff | Use the registered deadline for submission and keep the earlier date as an internal buffer. The earlier public-rules wording was not independently rechecked. | No |
| Registered bonus vs v2 §8 voice design | Registered wording says outbound voice; it does not settle eligibility of in-app voice | Obtain organizer confirmation before allocating bonus work or claiming it. | Owner decision if eligibility is confirmed |
| TMS PDF vs v2 §§4, 9 | The one-page PDF omits detailed PIN flags, response schemas and some example values present in v2 | Record the fields as earlier observations or open schemas. Independently verify before relying on them in runtime contracts. | Approval needed for later live sandbox work |
| Registered message hook vs v2 §9 pending behavior | Dashboard describes replying after acting. It does not define an uncertain-write response | Preserve shape and avoid false success. Ask organizer how pending replies are scored before release. | Owner review of the clarification |
| Kickoff, prepaid discussion vs v2 §§7, 9 | Kickoff says TMS sends the payment link; v2 describes use of an actual returned link | Verify the mode change and renderer contract. Only surface an authorized link actually supplied by TMS; never generate one. | No |

## Phase 01E trace update

M2 and M4 now have a local durable journal, exact synthetic mutation dispatch, and authenticated read-back predicates. M3 and M6 have a structured confirmation and shipment suppression boundary before any conversational interpreter is integrated. Live TMS authorization, replay and receipt shape remain verification work for Phase 01F. See the [command lifecycle](command-lifecycle.md).

## Phase 01F integration gate

The controlled sandbox run verified a dedicated authenticated read, a persisted and explicitly authorized reattempt, independent appointment observation, and a separately approved same-key replay with no additional observable effect. The live and phase acceptance matrices define exactly what the probe established. Attribution, other mutations, branch coverage, deployment and later phases remain outside this evidence. [L01–L20 and G01–G30](phase-01f-review.md#acceptance-matrices)

## Day 01 freeze status

The foundation supports M2 and the initial controlled M4 reattempt with independently observed intended state. General live write-back, evaluator routes, multilingual orchestration, operations workflows and broader safety integration remain Day 02 or later dependencies. The audit distinguishes the historical real sandbox gate from current synthetic verification. [Day 01 acceptance](phase-01g-review.md#day-01-acceptance-matrix)

## Phase 02A integration evidence

| Requirement | Source | Implementation and evidence | Status |
| --- | --- | --- | --- |
| M2 | Official TMS PDF, Day 02 handoff | Fixed HTTPS native path, read contract, bounded retries, one-use rolling quota, independent GET, synthetic transport and Wrangler tests | Implemented for synthetic verification. Actual native sandbox and deployment NOT EVALUATED. |
| M4 | Official write-back requirements and owner-approved disposition | Durable OBSERVED vs VERIFIED, tenant-scoped operator grant and latest trusted evidence reference, atomic retained/released lock audit, fresh proposal and confirmation | Internal mechanism verified with synthetic evidence. Public ops workflow stays planned. |
| M6 | Client brief and dashboard STOP safety | Shipment suppression, proposal invalidation, ordinary preflight and dispatch fences, human takeover, read-only reconciliation | Foundation verified synthetically; future messaging behavior remains planned. |
| Phase 02A A5/A6 | Day 02 handoff, explicit owner phase mandate | First admission 420,000 ms cutoff, persistent migration, reservation/cooldown checks at actual egress and bounded reconciliation | See acceptance evidence in [Phase 02A review](phase-02a-review.md). |

The owner approved ACKNOWLEDGE_AND_RETAIN_LOCK as the conservative disposition and AUTHORIZE_LOCK_RELEASE only with exact operator authority, reliable shipment-specific trusted evidence and atomic audit. This does not promote OBSERVED or authorize a mutation. See [command lifecycle](command-lifecycle.md#phase-02a-native-readiness-and-operator-resolution). M1, M3, evaluator endpoints, full ops, messaging, model integration and voice remain later work.

## Phase 02B interpreter foundation

M3 now has an offline candidate interface with bounded EN, HI, Hinglish and TA interpretation, typed trusted context, IST date/slot validation, and explicit ambiguity and fallback. M6 receives synthetic evidence for protected STOP, refusal, polarity, safe masking and model containment. Customer conversation, reminders, evaluator hooks, hosted model benchmarking, pilot outcomes and live effects remain later work. Interpretability and coverage are measured separately from command authorization. See the [Phase 02B acceptance matrix](phase-02b-review.md#acceptance-matrix) and [Phase 02C handoff](phase-02c-handoff.md).

## Phase 02B AI utility follow-up

M3 hosted semantic utility remains an open **P2** capability limitation. On 37 novel synthetic paraphrases, 20 returned locally and 17 were privacy-gated, including one correct clarification and 16 structurally unreachable intent misses. The instrumented synthetic adapter received zero calls. Intent was 21/37 at both baseline and architectural upper bound. Date expression and slot were each 9/13 at both baseline and upper bound. Actual hosted model accuracy remains **NOT EVALUATED**.

The limitation does not block deterministic Phase 02C orchestration. Final AI integration acceptance requires the [December 24 evaluation and privacy gate](phase-02c-handoff.md#deferred-december-24-model-integration-gate) to demonstrate incremental model utility while preserving the existing M6 safeguards.

## Phase 02C workflow evidence

The [Phase 02C review](phase-02c-review.md) maps C01–C72 to the actual verification, including separate entries for appointment, address, payment mode, refusal, consent, language, reminders, concurrency and migration. The [Phase 02D handoff](phase-02d-handoff.md) preserves the exact registered evaluator contracts. Phase 02B's deferred AI utility gate still applies.

Phase 02C.1 closes C36 for durable explicit voice preference capture. The synthetic evidence covers separate text and structured permission, standalone refusal, later revocation, duplicate and concurrent input, and restart under the original deadline. It also verifies tenant, global STOP and ownership fences. The actual outbound voice bonus B1 remains outside this implementation. C28 and C58 retain the owner-accepted external payment-link limitation for synthetic evaluator integration. Repeated-NDR redesign stays with Phase 02F.

## Phase 02D evaluator evidence

The registered evaluator shapes are implemented behind the default-disabled gate with encrypted tenant credential binding, scoped conversation capabilities, exact proposal exposure checks and truthful provider response status. The [Phase 02D review](phase-02d-review.md) traces D01–D70 to local HTTP and regression evidence. Organizer evaluator execution, scoring and native or deployed connectivity remain unevaluated.
