# RELAY — Phase 02G independent fresh-context review

**Independent verdict — CONDITIONALLY READY FOR DAY 03.** Unconditional Day 02 safety acceptance, external activation and real write demonstrations are blocked by P1-G01. Offline Day 03 work may begin only under separate owner authorization with the focused safety correction first.

## Scope and method

After the first audit and four draft deliverables were produced, a separate fresh-context read-only Codex reviewer was assigned the authoritative v2 reference, exact Git baseline, source and test inventory, requirement matrix, draft findings, regression results, synthetic AI diagnostics and Day 03 plan. The reviewer was restricted to local source and sanitized evidence. No owner-private credentials, raw pilot records, manifests, authorization receipts, private ledgers or provider bodies were supplied.

The reviewer independently read the relevant source and draft reports, verified current HEAD `51ab913a30ffa3b12093e9ac9058d9bc3f1c00ee`, checked all 126 recorded primary file hashes with zero mismatches, and confirmed the immutable v2 digest. The reviewer then parsed the three structured runtime accounting records from the fresh standard regression (each exactly once), the fresh unit JSON results, and the corresponding accepted archive-recorded identities. Raw logs and private values were not reproduced or transmitted. No runtime rerun by the reviewer, source edits, staging, changes to the index, provider calls, hosted inference or deployment occurred.

## Independently verified evidence

| Check | Reviewer conclusion |
| --- | --- |
| Primary baseline and v2 | Exact HEAD and 126/126 file hashes matched; authoritative digest unchanged |
| Unit identity | 363/363 archived file + full-name digest + status identities matched, 11 files, no additions or omissions |
| Read-only native runner | 69/69 scenario and verdict records matched, including order |
| Activation | 38/38 name, decision, consumed starts, recorded invocations, newly intercepted fetches and verdict records matched, including order |
| Synthetic write back | 57/57 full canonical accounting records matched as multisets in S01–S13, with differences in completion order only in S05/S10/S11 |
| Request limits | Zero escaped calls, eight starts maximum, one intercepted POST maximum; historical and fresh structured records agree |
| P1-G01 customer | Three explicit STOP variants persisted ALLOWED and emitted one agent reply across distinct synthetic sessions. Bare STOP and known conjunction control suppressed locally with no new reply. |
| P1-G01 evaluator | Independently inspected additional local synthetic evaluator HTTP log. Same three variants persisted ALLOWED and returned one reply, both controls suppressed with zero replies. Every tested probe had zero ordinary shipment mutation POSTs and zero escaped requests. |
| Outcome semantics | Synthetic OBSERVED and retained lock appropriately distinct from VERIFIED. Prior native GET claims scoped to historical read-only evidence. Actual provider opt-out or native write effect not shown by the STOP probes. |
| Official matrix | No false broad PASS class identified. M5 and M6 FAIL; other incomplete mandatory items remain PARTIAL. Unperformed external evaluations identified. |

The reviewer agreed that the P1 issue is a real contact-safety failure even when all accepted tests are green. The owner must authorize a focused deterministic correction and require independent safety retesting before release. The reviewer did not inspect private historical approval receipts or establish new provider observations.

## Challenges and resolutions

| Review challenge | Disposition and incorporated change |
| --- | --- |
| Ordinary native transport separate from synthetic fixture | **Accepted.** `worker/tenant/coordinator.ts:80–86` checks `TMS_MUTATIONS_ENABLED` independently. Current production configuration omits it. The primary review and finding P2-G05 now explicitly preserve disabled ordinary native writes. Day 03 Step 5 requires a separate native scope and egress decision before enabling that flag. The F2c synthetic runtime is never treated as protecting the ordinary native path. |
| Full 300-case harness must precede public gating rather than depend on deployment | **Accepted.** Day 03 Step 3b requires all 300 approved-local turn-by-turn journeys against fake TMS, grouped holdouts, ≥90% outcome and required-field targets and 100% safety/duplicate suite before public activation. Actual live evaluation remains separately authorized. |
| Operational metric and intake definitions | **Accepted.** Day 03 ingestion requires eligible case admission and paired authorized synthetic customer/test-inbox flow with independent read-back evidence, while retaining owner-controlled repeat policy. Metrics distinguish sent, delivered and replied, verified action-recovery proxy and actual delivered rescue, separate denominator/cost and unknown states. Return to automation is explicit and safely fenced. |
| Quota throughput terminology | **Accepted.** 40 pages at sustained 27 starts/minute is approximately 89 seconds of throughput, not a guaranteed lower wall-time bound under a rolling window with initial burst. |
| STOP probe evidence boundary | **Accepted.** Findings and main report clarify local durable suppression for controls, separate ordinary shipment mutation counts, no escaped requests and no assertion about an actual provider opt-out or intercepted opt-out count. |
| Independent raw-versus-summary comparison | **Resolved by additional read-only verification.** The reviewer initially distinguished inspected summary/hashes from a raw comparison. On follow-up the reviewer independently parsed the exact matched structured unit and runtime evidence from the accepted ZIP and fresh local logs, confirming all counts and trace multisets. No raw logs or private receipt data were shared. |

No disagreement remains on the conditional readiness verdict, classification of the P1 finding, C28/C58 and N30 PARTIAL, or the open hosted AI incremental-utility gate. The recommended dependency order preserves existing architecture; the earliest correction is safety, followed by persistent intake, actual operator visibility, offline evaluation and only separately authorized external operations.

The review is complete within offline and local synthetic scope. Current deployed provider behavior, actual organizer compatibility/scoring, current hosted model accuracy/latency/quota, actual rescue/cost outcomes, fluent-speaker and formal accessibility review remain outside the verified evidence. The owner retains authority for all future work; no Day 03 code was implemented during this review.
