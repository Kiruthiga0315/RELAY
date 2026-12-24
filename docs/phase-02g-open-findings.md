# RELAY — Phase 02G open findings and release gates

Checkpoint `51ab913a30ffa3b12093e9ac9058d9bc3f1c00ee`. The audit changes no implementation. P0 means critical, P1 high, P2 medium, P3 low. External dependencies and unevaluated criteria are explicitly distinguished from confirmed implementation defects. Prior acceptance remains recorded.

## Confirmed P1 — explicit STOP variants can fail to suppress

**P1-G01 — contact suppression recognition gap. FAIL.**

The client brief and registered M6 make contact refusal an overriding safety requirement. The existing safety helpers use anchored exact utterance patterns and a restricted conjunction/semicolon splitter. A clear directive followed by a comma, a direct refusal with an additional ordinary phrase, or an unsupported but explicit mixed-language clause can fail both `isDirectStop` and `isMixedStop`. The guarded customer channel and evaluator use the same helpers.

Affected source:

- `worker/conversation/contracts.ts:78–102` — direct and mixed STOP predicate. A comma alone is not a supported clause boundary. Even with a supported conjunction, an unrecognized adjacent clause causes the entire predicate to return false.
- `worker/ai/local.ts:31–32` — narrow full-utterance opt-out patterns.
- `worker/conversation/orchestrator.ts:335–344` — durable suppression only when the helper recognizes STOP or structured no-contact. `turn` falls through to ordinary interpretation and clarification at lines 456–467.
- `worker/customer/channel.ts:133–140` and `worker/evaluator/session.ts:108` — share this recognition boundary.

Fresh reproduction used the committed source, actual customer HTTP routes, existing synthetic fixture, real SQLite Durable Object and a deny-all outbound service under the loopback-only OS sandbox. Each input was sent to a separate fresh synthetic customer session, using its current revision and synthetic authorization. Only sanitized outcomes were retained.

| Synthetic input | Persisted contact after turn | Newly emitted agent reply | Ordinary shipment mutation POSTs |
| --- | --- | ---: | ---: |
| STOP | SUPPRESSED | 0 | 0 |
| STOP, tomorrow afternoon please. | ALLOWED | 1 | 0 |
| Please stop contacting me about this shipment. | ALLOWED | 1 | 0 |
| STOP, kal evening delivery kar dena. | ALLOWED | 1 | 0 |
| Tomorrow afternoon and STOP | SUPPRESSED | 0 | 0 |
| STOP and unsubscribe are labels | ALLOWED | 1 | 0 |

The last row is a negative control for reported speech. Additional direct predicates for a Hindi contact refusal followed by an English delivery clause returned false and the semantic interpreter clarified; that fourth failure is source/semantic evidence, not an additional HTTP reproduction.

A separate synthetic evaluator HTTP reproduction returned one reply and persisted ALLOWED for each of the same three failing English/Hinglish variants. Bare STOP and the known conjunction control persisted SUPPRESSED and returned zero replies. All five evaluator cases recorded zero ordinary shipment mutation POSTs and zero escaped calls. These control observations establish durable local suppression behavior. They do not establish actual native provider opt-out or enumerate opt-out POSTs.

The fixture recorded zero outbound escapes. No actual customer contact or real TMS mutation occurred. A separate first attempt at the targeted probe used an out-of-range synthetic fixture tenant and returned HTTP 500 at bootstrap; its corrected repeat used the accepted 600–699 tenant range and produced the table above. No application adjustment was applied.

**Impact.** An explicit request to stop contacting the customer may be ignored and an automated reply sent. Consent remains ALLOWED durably. It is a safety failure even with no shipment mutation, and it cannot be dismissed as an intent-accuracy issue. Current generic safe clarification prevents an unauthorized delivery write in these cases but itself violates the no-contact request.

**Required correction.** Owner-approved focused deterministic safety remediation before enabling either public channel or undertaking live outreach. Recognize explicit unquoted contact-revocation directives independently of unfamiliar neighboring requests, handle punctuation and multilingual examples, and fail conservatively when true contact refusal is clear. Retain reported-speech, quotation, prompt injection, explicit negation, parcel refusal, no-calls-only, opt-in, version, STOP, takeover and pending-write distinctions. Add paired property/negative tests, actual customer/evaluator HTTP tests, restart and duplicate input, reminder suppression, voice suppression and in-flight reconciliation cases. No hosted model should decide global consent. Repeat the full accepted suite and independent review.

**Phase gate.** Blocks unconditional Day 02 safety sign-off and all Day 03 public/live activation. Day 03 may proceed only with this correction as the first authorized safety checkpoint, followed by synthetic implementation of other mandatory work. Responsible owner: repository implementation team under owner's explicit scope approval. Owner approves corrected safety vocabulary/boundary and independent audit before release.

No confirmed P0 issue was established in the audited local configuration; this is not a guarantee about untested deployment.

## Other retained findings

| ID / severity | Type / component | Evidence, impact and current status | Correction / owner / blocking condition |
| --- | --- | --- | --- |
| P2-G02 / P2 | AI fixed-frame utility | Existing 37-case slate again 21/37 intents, 9/13 dates, 9/13 slots, zero model calls, 16 structurally unreachable misses. New 34 synthetic cases had baseline 12/34, date 4/12, slot 4/13, 3 model-eligible cases only. **PARTIAL capability.** | AI and privacy reviewer: mandatory December 24 held-out incremental utility gate. No relaxation by generic regex redaction. Separate owner approval before hosted model/quota. Does not block offline operations foundations; blocks final AI capability acceptance. |
| P2-G03 / P2 | Pre-auth tenant allocation | `worker/evaluator/routes.ts` calls `resolveTenant` then upstream admission. `worker/tenant/identity.ts` binds encrypted credential before provider authentication. Historical 3 rejected synthetic credentials created 3 tenant bindings, 0 recovery/public sessions; fresh regression retains this behavior. Resource/storage abuse exposure for enabled evaluator. | Identity/rate reviewer: design pre-auth bounded allocation, safe auth outcome, admission caps, per-key privacy and no extra judge contract fields. Blocks external evaluator enablement. |
| P2-G04 / P2 | Customer production invitation, session lifecycle and retention | `worker/customer/authorization.ts`, `state.ts`, `channel.ts` bind encrypted expiring cookie/session, protect exact turn identities; fixture-only bootstrap. Production identity issuance, revocation/rotation, deletion and retention policy/job not established. Evaluator handle is possession-scoped and lacks embedded expiry; durable session checks bound workflow but publication lifetime needs a decision. | Owner + identity/privacy reviewer: explicit production invitation, credential lifecycle and retention/erasure policy, cross-tenant negative tests, current session revocation and logs. Blocks production issuance. |
| P2-G05 / P2 | Native deployed connectivity and release configuration | Main Worker local regressions and two historical isolated authenticated native read rounds. Default customer/evaluator disabled; broad ordinary native write flag `TMS_MUTATIONS_ENABLED` is absent from production config and separately checked in `worker/tenant/coordinator.ts:80–86`. If enabled, the general native path is distinct from the fixture-only F2c guard. No deployment or account/binding evidence. **NOT EVALUATED.** | Owner provides Cloudflare free-account confirmation and separate deployment/secret approval. Leave the native mutation flag unset until the actual native egress policy is independently reviewed and separately approved. Deployed connectivity and quota require separately bounded authorization. Blocks public/live readiness. |
| P2-G06 / P2 | Organizer evaluator contract | Exact local JSON paths validated; original dashboard expects action completed before reply. Pending, replacement confirmation code and empty suppression response compatibility with organizer scoring/timeouts unverified. **NOT EVALUATED.** | Owner/organizer: seek clarification and separately approve actual organizer-compatible sandbox test. Preserve honest pending rather than falsely claiming success. Blocks final M3/M4 delivery. |
| P2-G07 / P2 | Privacy at deployment, comprehensive license/advisory review | 126 Git-visible files scanned, 0 confirmed secrets; existing two deliberate synthetic controls. Archive filenames checked including benign 5-row synthetic independent-retest JSONL. Live logging/redaction and release-wide license compliance unmeasured. | Owner/release reviewer: offline history audit, distribution notices, current dependency advisory review under authorized network access, deployed log privacy/incognito checks. Deployed logging NOT EVALUATED; license PARTIAL. Blocks publication/deployment readiness. |
| P2-G08 / P2 | Actual provider contract N30 | F2b and F2e GETs succeeded independently. Fresh E proves exact private reason and appointment nullness plus timestamp, but event string withheld. Official API names timeline without event vocabulary or semantics. **PARTIAL.** | Provider/owner: authoritative schema and attribution semantics, then separate limited read scope only if worthwhile. No speculative event or VERIFIED claims. Does not block synthetic Day 03 console. |
| P2-G09 / P2 | C28 and C58 payment link | Official POST documents mode prepaid, no supported returned link field. Kickoff assigns payment link sending to TMS. Local simulated link was withheld. **PARTIAL**, owner accepted. | Provider/owner: establish returned/link delivery trust contract if required. Continue truthful verified prepaid versus payment completed. No fabricated URLs. |
| P2-G10 / P2 | F12/F52 | Core endpoint contract and millisecond recovery transition tests exist; actual webhook/provisioning behavior and separately injected exact-ms egress timing unverified. **PARTIAL**, owner accepted. | Owner/provider and reliability reviewer: bounded synthetic exact-ms egress test and contract verification before applicable live activation. |
| P2-G11 / P2 | Multilingual and accessibility evidence | Native script template and historical screenshots pass selected scenarios. Fresh isolated Chrome failed before readiness; Chrome diagnostic shows blocked crashpad settings and singleton socket directory. No native assistive-tech or fluent human review. **NOT EVALUATED** for those measurements. | Owner/fluent reviewers: independently label holdouts, native text review, browser keyboard/focus/reduced-motion/wrapping in compatible isolated environment and formal accessibility assessment. |
| P3-G12 / P3 | Documentation links and stale status | Six accepted supporting/preparation docs remain outside commits. Current implementation review links to four untracked documents; earlier traceability and health phase are historical, not current capability status. | Owner separately authorizes documentation checkpoint/README evidence reconciliation when ready. Preserve old evidence and final scope. No impact on local runtime. |
| P3-G13 / P3 | Performance and reliability metrics | Fresh build records asset sizes and local scenario timings; no current browser performance trace or production SLO measurement. | Day 03 operator: instrumentation and explicit measurement of provisional budget in plan. Do not claim latency or reliability SLA from local regression duration. |

## Mandatory implementation gaps

| Gap | Current status | Dependency / owner |
| --- | --- | --- |
| Continuous NDR ingestion | OPEN / M2 PARTIAL. Known-shipment bounded scan only. No scheduled durable cursor loop, verified webhook, or continuous intake. | Day 03 first mandatory backend slice after P1 correction. Owner chooses polling/webhook strategy and authorizes later live operations individually. |
| Repeated-NDR reopening | Unauthorized / design OPEN. Existing identity record and conflict quarantine preserve one shipment scope. | Explicit owner policy on NDR occurrence ID, active/closed predecessor, STOP, uncertain or observed lock, new scope and proposal; default review-only for repeated/conflicting occurrences. |
| Operations console | OPEN / M5 FAIL. No real queue, filter or operator API/UI despite internal takeover/status methods. | Day 03 after durable intake and operator authorization design. Use actual durable data, truthful metrics. |
| 300-case evaluation and per-brand config | G1/G2 FAIL as unimplemented. Synthetic slates cannot stand for pilot outcomes. | Plan separate local group-aware evaluation after workflow stability; versioned config/safety precedence if time permits. |
| Voice bonus | Explicit opt-in foundation only; no actual voice session. | Owner/organizer consent and free channel eligibility first. No calls or outreach authorized. |

No finding was repaired during Phase 02G. All actual hosted accuracy, deployment, organizer evaluation, business impact and competition score remain unevaluated.
