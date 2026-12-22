# Phase 01F controlled TMS verification

The Day 01 integration gate ran against one dedicated synthetic shipment through the local RELAY Worker and its SQLite Durable Object. An authenticated GET established ownership and eligibility. The journal admitted the exact confirmed reattempt and persisted its request and key before dispatch. A separate GET showed the exact appointment. The owner separately approved one same-key replay. The final GET showed the same appointment, status, opt-out flag, and timeline. RELAY retained `OBSERVED` because the provider response offered no attributable receipt.

## Repository and authorization

Work started on `main` at `89144f7b3f20847d8dd8c65a7dd401481d31e508` with 17 modified and seven untracked Phase 01E files. The owner authorized the local Phase 01E commit `7dcdb349f229275b3f34954becb212fcf80eb4e4`. The 24 committed files matched the prior owner-audit archive. Phase 01F changes are unstaged. Package dependencies and the normal Wrangler entry point are unchanged. The v2 specification SHA-256 is `6a8e57bdec38b6287788b12dbb212c2de7950f5d895dd12a37a7fda025d4f2fd`.

The approved dedicated tenant was `RELAY-01F-synthetic-957d5720`. The synthetic AWB ends in `69E614`. The approved reattempt was **24 December 2026 IST, afternoon**, with a synthetic note. Full credentials, raw responses and runtime databases were kept out of this report. There was no remote, deployment, publication, webhook registration, paid activity, or Phase 01G work.

## Live trace

Times are measured at the outbound transport. Provisioning used only the documented free-sandbox setup endpoints. Shipment operations used the shared RELAY client, credential binding, durable authorization, reservation, dispatch, and reconciliation paths.

| Step | Result |
| --- | --- |
| Dedicated tenant and NDR creation | One tenant POST returned HTTP 201 in 227 ms. One authenticated synthetic NDR POST returned HTTP 201 in 145 ms. The reason and language codes came from the supplied sandbox fixture vocabulary. |
| Read-only discovery | Shipment GET returned HTTP 200 in 139 ms. The exact AWB matched, status was `NDR`, opt-out was false, payment mode was `COD`, appointment was null, and the timeline had one entry. The filtered NDR feed returned one matching record. Open NDR page 1 returned 50 entries and cursor 2. Page 2 returned 50 entries and cursor 3. The three NDR calls returned HTTP 200 in 35, 58, and 55 ms. The requested page size was 50. |
| Proposal and confirmation | The proposal used fresh authenticated shipment evidence and local allowed contact. The matching tenant, AWB, conversation, proposal ID and revision passed exact confirmation. The command was observed as `READY` with zero attempts before dispatch. |
| Authorized reattempt | Two eligibility GETs returned HTTP 200 in 146 and 41 ms. The first was for proposal evidence, and the second was dispatch preflight. RELAY sent one reattempt POST, which returned HTTP 200 in 66 ms. |
| Independent verification | Journal and final evidence GETs returned HTTP 200 in 61 and 59 ms. The exact date and slot were present, status was `REATTEMPT_SCHEDULED`, opt-out remained false, and the timeline had two entries. The journal recorded one attempt and disposition `OBSERVED`. |
| Separately authorized replay | RELAY used the original command and retained its disposition. Preflight GET returned HTTP 200 in 140 ms. The egress bridge matched the exact persisted request bytes and key against the first send, using the same path, method and content type. The one replay POST returned HTTP 200 in 38 ms. |
| Final independent verification | GET returned HTTP 200 in 53 ms. The date and slot matched. Status, opt-out and the serialized timeline were equal before and after replay. Timeline count stayed two. There was no additional observable reattempt effect in this read-back. The journal retained `OBSERVED`. |

The initial three application read operations timed out while using the direct local Worker/RPC invocation. The loopback asynchronous harness and fixed-origin transport binding restored outbound access. The guard forwards only the scoped route from the local Worker. It strips internal headers, does not follow redirects, and writes a private exclusive attempt marker before forwarding. No setup or shipment POST was retried. The successful read path was tested before the first shipment POST.

## Provider contract

| Field or behavior | Classification | Evidence |
| --- | --- | --- |
| Bearer auth, shipment GET, next-page semantics, reattempt inputs, allowed IST window, key header, and per-key limit | DOCUMENTED | Official local Dellivery sandbox PDF. Reattempt takes ISO date, one of the documented slots, and note. It accepts the Idempotency-Key header. |
| Shipment AWB | OBSERVED | A string matching the dedicated NDR AWB in authenticated GETs. Cross-tenant provider behavior was covered synthetically. |
| Shipment status and opt-out | OBSERVED | `NDR` before dispatch, `REATTEMPT_SCHEDULED` afterward, boolean `opted_out` false throughout. Unknown or missing eligibility evidence fails closed. |
| Payment mode | OBSERVED | `payment_mode` was uppercase `COD` on this shipment. Lowercase `cod` and `prepaid` remain synthetic authorization assumptions for the separately scoped payment action. Live payment mode mutation was outside scope. |
| Appointment | OBSERVED | Explicit `next_attempt: null` before dispatch. An object with exact date and slot after. Provider semantics for replacement of an existing appointment remain UNKNOWN. |
| Timeline entries | OBSERVED | Entries presented `event` and `at` strings in this run. The compared timeline grew from one to two on the initial request and stayed at two with equal contents after replay. |
| Stable timeline event ID and per-event idempotency key | SYNTHETIC ONLY | Neither appeared in this live response. The provider contract gives no attributable receipt rule. `OBSERVED` is the supported disposition. |
| Pagination | DOCUMENTED and OBSERVED | Requested `per_page=50`; filter matched one row with terminal null; unfiltered continuation advanced on the first two pages. Full feed traversal was outside this probe. |
| PIN validation and serviceability | DOCUMENTED; current live probe NOT EVALUATED | The reattempt does not require PIN proof. Existing synthetic coverage remains and prior v2 sandbox observations are historical context. |
| Replay retention, unobserved side effects and other mutations | UNKNOWN | One sandbox replay supports equality of these read-back fields. Retention, concurrent semantics, and a universal provider guarantee remain unverified. |

## Audit corrections

| Finding | Disposition and verification |
| --- | --- |
| F01 · Reconciliation assumptions | Preserved the provider-state and command-attribution distinction in [policy.ts](../worker/commands/policy.ts). The observed no-ID/no-key timeline remains compatible with `OBSERVED`. No invented event identity. Focused response-shape and evidence regression in [phase-01f.test.ts](../tests/unit/phase-01f.test.ts). |
| F02 · Replay safety | Normal recovery has no live POST replay. The private probe claims one replay after a fresh read and repeats the persisted bytes and key through the durable rate limiter. The command does not return to READY. [journal.ts](../worker/commands/journal.ts) and [sandbox-test.ts](../tests/runtime/sandbox-test.ts) cover command identity and repeat refusal. |
| F03 · Workflow version | Every actual journal-driven workflow change advances the conversation version. A durable projection cursor preserves the immutable authorization version. STOP advances the cursor only if it still owns that version. Human takeover fences workflow writes and leaves dispatched work reconcilable. The new runtime regression reproduced stale committing versions before the fix. |
| F04 · Rate deferrals | A local quota denial or provider-only 429 preserves the check budget. A preceding real failure remains counted. The hard recovery deadline is seven minutes from durable admission. The fixture verifies repeated deferral, successful follow-up, and deadline exhaustion. Existing read-failure exhaustion remains covered. A configuration of one request per minute can exhaust the deadline before a preflight and write both fit. The system escalates in that case. |
| F05 · Existing appointment | Reattempt eligibility requires explicit null at proposal and dispatch. A non-null or missing value fails closed. A red/green unit test covers existing matching, different and unknown appointments. Provider replacement behavior remains untested. |
| F06 · Live boundary | The default Worker never configures live mutation transport. The test-only entry point uses local authenticated dispatch and a fixed-origin bridge. The grant fixes tenant, AWB, command mode, action and exact body. The normal Worker still returns 404 on mutation and diagnostic routes. |
| F07 · Automatic live replay regression | Only a separate private grant for the selected command enables this experiment, and durable claim plus file exclusivity block additional sends. Synthetic and live traces show one first send and one separately authorized replay. |
| F08 · Unauthorized probe regression | Missing approval, a mismatched AWB and the wrong replay command fail before a POST. Existing tests also cover foreign confirmation, arbitrary mutation URI rejection, STOP and takeover. |

Fresh-context Codex review identified two additional replay blockers. A malformed original-marker value could skip the digest comparisons, and the service bridge did not carry the Worker’s abort signal. Replay now requires both valid original digests. The internal bridge carries an absolute deadline, which the Node transport checks before forwarding and strips from the external request. The corrected bridge passed the synthetic original-bytes, one-replay and duplicate-refusal checks before the approved live replay.

The final local suite also rejects a malformed original marker. A follow-up review tightened the positive time-remaining check immediately before egress. These refinements were verified with synthetic transport. The synthetic replay fixture checks comparison wiring and repeated-request refusal. The live read-back above is the evidence for the actual provider’s behavior.

## Acceptance matrices

PASS refers to the evidence in this phase. L12 and G12 assess whether the limitation was represented accurately. They do not assert attribution.

| Live check | Result | Evidence |
| --- | --- | --- |
| L01 · Dedicated tenant | PASS | One HTTP 201 under the approved synthetic name. |
| L02 · Dedicated NDR | PASS | One HTTP 201 and matching filtered NDR. |
| L03 · Authenticated GET | PASS | HTTP 200 through RELAY. |
| L04 · Tenant and AWB | PASS | Dedicated encrypted tenant binding and exact AWB matched. |
| L05 · Actual response shape | PASS | Sanitized field matrix above. |
| L06 · Persisted proposal | PASS | Shared proposal path accepted and persisted the exact requested values. |
| L07 · Scoped confirmation | PASS | Journal confirmed the exact proposal binding. |
| L08 · Command and key persisted | PASS | READY, zero attempts, and first dispatch used the stored encrypted command. |
| L09 · Application reattempt | PASS | One application POST, HTTP 200. |
| L10 · Independent GET after mutation | PASS | Two fresh authenticated GETs, both HTTP 200. |
| L11 · Exact appointment observed | PASS | 24 December 2026 IST, afternoon. |
| L12 · Attribution limit reported | PASS | OBSERVED and no attributable receipt. |
| L13 · Separate replay approval | PASS | Owner approved the recorded command after initial read-back. |
| L14 · Identical bytes and key | PASS | Both original fingerprints matched before egress. |
| L15 · Independent replay read-back | PASS | GET, HTTP 200. |
| L16 · Extra observable effect | PASS | Appointment, status and timeline equal; two entries at both reads. |
| L17 · Durable rate limiter | PASS | The application reserved capacity for every shipment GET and both shipment POSTs. |
| L18 · Uncontrolled retry | PASS | Two shipment POSTs total, one per separately authorized operation. |
| L19 · Unauthorized shipment mutation | PASS | Both writes scoped to the dedicated synthetic AWB. |
| L20 · Scoped data protection | PASS | No credentials or raw customer data in captured evidence. |

| Phase criterion | Result | Evidence |
| --- | --- | --- |
| G01 · Authoritative sources | PASS | Repo, full v2 and official PDF inspected. |
| G02 · Phase 01E reproduced | PASS | 81 baseline tests and six local Wrangler sessions. |
| G03 · Audit findings | PASS | Findings and remaining limits documented above. |
| G04 · Contract observations | PASS | Typed sanitized field comparison. |
| G05 · Dedicated synthetic scope | PASS | One tenant and shipment. |
| G06 · Credential protection | PASS | Existing binding and encrypted durable storage. |
| G07 · Actual application GET | PASS | HTTP 200. |
| G08 · Exact proposal and confirmation | PASS | Shared journal admission. |
| G09 · Key persisted before POST | PASS | Immutable journal command with zero attempts before dispatch. |
| G10 · Actual RELAY reattempt | PASS | HTTP 200. |
| G11 · Independent read-back | PASS | Exact appointment observed via fresh GET. |
| G12 · Honest attribution limit | PASS | OBSERVED retained. |
| G13 · Separate replay approval | PASS | Owner approved after reporting first evidence. |
| G14 · Original bytes and key | PASS | Both fingerprints matched. |
| G15 · Extra observed effect | PASS | No change in intended appointment, status, opt-out or timeline. |
| G16 · Automatic live replay disabled | PASS | Scoped manual probe and separate durable claim. |
| G17 · Rate limit and cooldown | PASS | Existing quota and Retry-After path retained; repeated deferral tests. |
| G18 · Public arbitrary mutation proxy | PASS | Default Worker mutation and diagnostic requests return 404. |
| G19 · Normal Worker fail-closed | PASS | No sandbox grant or mutation transport in the default configuration. |
| G20 · STOP and takeover | PASS | Existing synthetic command-alarm and mutation-race scenarios pass. The private replay claim was inspected for the same fences. |
| G21 · Workflow version | PASS | Stale committing revision rejected after journal projection. |
| G22 · Bounded quota deferral | PASS | Repeated quota deferral, recovery and expiry exercised synthetically. |
| G23 · Appointment protection | PASS | Matching, different and unknown existing appointments are rejected. |
| G24 · Regression commands | PASS | [Verification ledger](verification.md#phase-01f-verification). |
| G25 · Runtime harness | PASS | Migration, alarms, restart, abrupt termination and sandbox boundary scenarios. |
| G26 · Scoped leakage checks | PASS | Source, diff, browser assets, reports and local durable state checked. |
| G27 · Evidence classification | PASS | Documented, observed, synthetic and unknown behavior identified above. |
| G28 · External scope | PASS | Only authorized sandbox setup, reads, reattempt and replay. |
| G29 · Authoritative v2 digest | PASS | Original SHA-256 preserved. |
| G30 · Phase 01G and Day 02 | PASS | Neither started. |

## Skill usage and owner review

The installed skills below were applied with the phase contract taking precedence. The local review used fresh-context Codex only. No private documents, credentials or source went to an external reviewer.

| Installed source | Contribution and evidence |
| --- | --- |
| `/Users/kiruthiga/.codex/skills/using-agent-skills/SKILL.md` | Selected the phase-specific workflows and read their local instructions. |
| `/Users/kiruthiga/.codex/skills/constraint-driven-development/SKILL.md` | Preserved strict compilation, lint, existing tests, and per-operation approvals. |
| `/Users/kiruthiga/.codex/skills/source-driven-development/SKILL.md` | Used the official local TMS contract and Cloudflare’s local runtime documentation to scope transport and RPC. [Miniflare documentation](https://developers.cloudflare.com/workers/testing/miniflare/get-started/) |
| `/Users/kiruthiga/.codex/skills/api-contract-checker/SKILL.md` | Mapped documented and observed shipment, timeline and pagination shapes, and kept attribution unverified. |
| `/Users/kiruthiga/.codex/skills/integration-test-planner/SKILL.md` | Exercised private Worker, SQLite Durable Object, shared journal and fake or authorized provider on the same path. |
| `/Users/kiruthiga/.codex/skills/test-driven-development/SKILL.md` | Reproduced the appointment and stale workflow version defects before implementing the guards. |
| `/Users/kiruthiga/.codex/skills/doubt-driven-development/SKILL.md` | Fresh-context review checked STOP cursor ownership, deferral classification, replay fingerprints and bridge deadlines. |
| `/Users/kiruthiga/.codex/skills/systematic-debugging/SKILL.md` | Isolated socket permission and Worker/RPC transport failures before retrying the synthetic suite or live reads. |
| `/Users/kiruthiga/.codex/skills/security-and-hardening/SKILL.md` | Scoped owner grants, fixed-origin bridge, secret-free output, local credential protection, and replay consumption. |
| `/Users/kiruthiga/.codex/skills/code-review-and-quality/SKILL.md` | Reviewed the authorization and recovery changes against their callers and the live boundary. |
| `/Users/kiruthiga/.codex/skills/verification-before-completion/SKILL.md` | Captured current command results, scoped privacy checks and measured provider outcomes. |

Owner review files are [journal.ts](../worker/commands/journal.ts), [policy.ts](../worker/commands/policy.ts), [schema.ts](../worker/tenant/schema.ts), [coordinator.ts](../worker/tenant/coordinator.ts), [transport.ts](../worker/tms/transport.ts), [sandbox-probe.ts](../scripts/sandbox-probe.ts), [sandbox-worker.ts](../tests/runtime/sandbox-worker.ts), [sandbox-test.ts](../tests/runtime/sandbox-test.ts) and [phase-01f.test.ts](../tests/unit/phase-01f.test.ts). Implementation decisions include the test-only bridge, a seven-minute recovery deadline and the schema v4 projection cursor. No material deviation from v2. The provider contract does not establish attributable receipts or a key-retention guarantee. Branch coverage remains **NOT EVALUATED**. Phase 01G can be proposed for a separate owner decision.
