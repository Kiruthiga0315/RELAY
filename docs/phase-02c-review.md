# RELAY Phase 02C review

## Verdict and release boundary

**Implementation complete for the approved Phase 02C scope. Phase 02D is CONDITIONALLY READY for owner-approved, synthetic evaluator integration.** Phase 02C.1 completes explicit voice opt-in and revocation capture. C28 and C58 remain partial because the provider contract does not establish a supported returned payment link. The owner accepts that external limitation for synthetic evaluator integration. Confirm evaluator message identity, stale confirmation handling and truthful pending outcomes before release. Phase 02D has not started.

## Checkpoint and requirements

Phase 02C began from clean `main` at `e071a6155018aa7d88c1c45b6c48c3fc85a4411d`, parent `65f8b6ccb0955e28dbb53e8964c7235de58554cd`, two commits ahead of the local `origin/main` tracker at `a29cb7ac2c6d17dbf4402d6d9c85f3c35d7a982d`. No files were staged and no commits or pushes were created. Historical migration ancestors `82a28c7e366ecefcfdb90d4d1c9c06404729362a`, `89144f7b3f20847d8dd8c65a7dd401481d31e508`, `7dcdb349f229275b3f34954becb212fcf80eb4e4` and `e7d9741ffb518bbbdc08711fb55d5e630d17d15c` remain reachable.

The authoritative v2 digest is `6a8e57bdec38b6287788b12dbb212c2de7950f5d895dd12a37a7fda025d4f2fd`. Its recovery paths, SQLite architecture, consent axes, IST calendar and evaluator requirements guide this implementation. The official provider documentation specifies the write payloads, PIN lookup and shipment read-back. The official evaluator shapes and provider evidence gaps are recorded in the [TMS contract inventory](tms-contract.md) and [Phase 02D handoff](phase-02d-handoff.md). The registered source materials stayed local. The accepted Phase 02B audit ZIP and utility addendum still match their accepted digests.

## Architecture and lifecycle

The existing tenant Durable Object exposes `startRecovery(awb, locale?)`, `processRecoveryTurn(turn)`, `getRecovery(id)` and `takeOverRecovery(id, workflowRevision)` server-side. Typed requests, response and error contracts are documented in the [Phase 02D handoff](phase-02d-handoff.md). The same interface is intended for evaluator and chat adapters. No HTTP routes were added. The DO checks tenant binding and queries only its own SQLite state. Its typed, existing TMS client and journal handle provider operations.

Initialization requires an exact eligible shipment and one matching open NDR event. Known address, COD, refused and unavailable categories use different opening prompts. An unknown provider reason uses a neutral prompt. No documented not-ordered provider reason code was available, so the customer dispute path uses explicit customer meaning without guessing an NDR code. Initialization is idempotent for the admitted shipment and preserves its original seven-minute deadline and logical opening ID.

The orchestrator reuses `NEW`, `CONTACTED`, `COLLECTING`, `AWAITING_CONFIRMATION`, `COMMITTING`, `WRITE_UNCERTAIN`, `VERIFIED_RESOLVED`, `NEEDS_HUMAN`, `HUMAN_OWNED` and existing closure states. Consent, voice preference, owner and provider evidence remain separate. A normal turn evaluates durable identity and revision, suppression and abuse, ownership, active work and proposal scope before choosing a deterministic next step. Structured help goes to human review. No authority comes from customer text or interpreter results.

- **Reattempt.** Collects a valid IST date within today through +3 excluding Sundays and one of three allowed slots. Confirmation shows the exact date and slot. Explicit edits retire the prior offer. A correction with ambiguous alternatives invalidates old authorization and triggers clarification.
- **Address.** Collects four exact labeled or structured fields. It validates six-digit PIN syntax, complete fields, and provider serviceability for that PIN. Changing an address invalidates the proposal and rechecks serviceability. Exact fields appear only after protected proposal retrieval for the authorized customer. An attributed address verification permits a separately requested scheduling workflow within the same deadline. This uses a fresh proposal and independently confirmed mutation.
- **Prepaid.** Fresh provider facts establish COD eligibility. Already marked prepaid and unknown mode have separate outcomes. A verified conversion says payment remains unconfirmed. The response body of the payment mutation is unspecified. A fixture response containing an unsupported link tests withholding and cannot establish link provenance.
- **Refusal and dispute.** An explicit parcel refusal creates a return proposal. Confirmation yields a narrowly scoped RTO operation, and attributable evidence projects `CLOSED_REFUSAL`. A not-ordered claim escalates without automatic RTO. A rejected slot, STOP and silence carry no parcel refusal authority.
- **Consent, takeover and silence.** Global STOP persists suppression, invalidates proposals, fences unsent ordinary commands and records the narrowly scoped provider opt-out. A provider error cannot reopen local consent. Explicit voice permission and refusal update a separate preference. Existing operator takeover fences automation while an already-dispatched operation can still be reconciled. The owner accepted a logical reminder after two minutes inside the original seven-minute deadline. Silence closes as `CLOSED_NO_REPLY` with a human-review reason. Logical records provide no evidence of external delivery.
- **Provider outcomes.** Stable encrypted commands use existing rate, cancellation and journal controls. READY, DISPATCHING, RESPONSE_UNVERIFIED, WRITE_UNCERTAIN, OBSERVED and VERIFIED receive distinct pending, review or success copy. Matching provider state without attribution remains OBSERVED. Phase 02A operator release rules remain in force. The orchestrator issues no operator grant and never replays ordinary commands.

## Storage, restart and privacy

The v5 tables have workflow, command and authorization evidence but lack current collection, message deduplication, response and reminder state. Schema v6 adds only `recovery_conversations`, `recovery_turns` and their due indexes. The original conversation, recovery window, command and proposal rows remain the source of truth. Draft state holds action, dates and slots. Turn rows hold opaque identity, locale, reply code, linked proposal when relevant and timestamp. They hold no raw customer text or address values. Exact addresses are contained in existing protected envelopes. The runtime scans for targeted leakage in output, persisted state and browser assets. The artifact excludes the private corpus, credentials, runtime databases and build output.

Proposal and command admission and STOP link durable turn outcomes within the same journal transaction. Stable logical IDs and an in-flight reservation prevent repeated local effects. If a crash leaves an unfinished marker, current state can be retrieved without automatically reapplying the original turn. Confirmations use both a conversation revision and the journal's workflow/proposal version. STOP and ownership fences are rechecked after asynchronous provider work and protected rendering. SQL migration is transactional with injected rollback and populated historical checkpoints. No destructive database downgrade is supported.

English, Hindi, Hinglish and Tamil use static response templates and localized slots. Language changes preserve collection and proposal context. Roman Tamil falls back to trusted structured input when wording is unclear. Fluent-speaker verification is outstanding. The Phase 02B fixed-frame P2 remains open. December 24 requires a fresh independently labeled evaluation, reachability and baseline comparison, demonstrated incremental utility, and privacy-reviewed representations preserving safe negation, contrast, correction and grounded alternatives. Hosted model accuracy, latency and quota remain unevaluated. [AI usage](ai-usage.md)

## Phase 02C.1 voice consent

The existing tenant-bound `processRecoveryTurn` accepts an exact first-person permission phrase or a trusted structured `allow_voice_call` choice that represents an explicit customer action. This choice has no shipment proposal `replyTo`. Dedicated local matching covers the reviewed English, Hindi, Hinglish and Tamil phrases, including supported romanized forms. It grants no meaning to a bare affirmative, question, quoted or reported speech, conditional wording or other out-of-pattern text. The voice decision runs before general semantic interpretation. The Phase 02B model schema and privacy gate are unchanged.

| Transition | Guard and effect |
| --- | --- |
| `UNKNOWN → ALLOWED` | Explicit permission with the exact current revision, active automation-owned workflow, allowed contact and time remaining in the original recovery window. |
| `UNKNOWN → SUPPRESSED` or `ALLOWED → SUPPRESSED` | Explicit refusal, revocation or structured `no_calls` choice. A stale refusal can safely withdraw permission, while future revisions and reused message identities cannot introduce another action. |
| `SUPPRESSED → ALLOWED` | Disallowed. The owner has approved no re-enable policy. |
| Global STOP | Global contact becomes `SUPPRESSED` independently of the historical voice preference. A combined permission and clear STOP applies only STOP. |

The voice column and the turn evidence commit in the same schema v6 transaction. The persisted turn identifies its tenant-scoped conversation, message ID, localized response, decision and text or structured source, and timestamp. The same turn advances the conversation revision and records that the customer responded for reminder purposes. No raw utterance, phone number, call job, provider command, or shipment proposal is created. Claiming the same message ID twice does not apply the decision twice. A replayed grant acknowledgment is withheld after revocation, STOP, expiry or takeover. Restart restores both current state and the committed evidence. Voice preference changes leave the shipment workflow, workflow revision, proposals, commands and deadline unchanged.

## Independent review

An independent read-only review used the actual v6 schema, orchestrator and journal with in-memory SQLite and synthetic shipment evidence. It reproduced a **P1** where “tomorrow afternoon” left a morning offer active and a subsequent bound yes admitted the wrong time. It also reproduced **P2** retrieval that omitted the exact previously shown prompt, and a duplicate STOP which advanced the revision. Additional probes found wrong-action rejection and unsafe mixed STOP classification. The implementation now invalidates compact and ambiguous changes, binds rejections, distinguishes finished STOP from interrupted work, reconstructs the current prompt and requires independently recognized STOP clauses. Targeted mixed STOP coverage also includes recognized Roman Hindi conjunctions and an exact labeled address form.

The independent retest confirmed exact replacement and invalidation, stale and expired yes fencing, exact prompt reconstruction after instance recreation, duplicate STOP revision stability and one logical opt-out intent, mixed STOP positive and negative controls and rejection scope.

A second read-only pass reproduced a **P1** in the new address follow-on. An address command verified after abuse could reopen automation when asked to reschedule. The transition now checks durable abuse closure and records the scheduling turn atomically with the reopening. Independent retesting confirmed that preserved attributable address evidence stayed unchanged, text and structured follow-on both remained fenced, and ordinary consented follow-on still worked within the original deadline. It also confirmed that exact standalone STOP suppressed contact alongside valid newline-separated address labels or fields containing a conjunction. No P0/P1 remained in the retested paths. These reviews used synthetic evidence, no network and no workspace mutations by the reviewer.

The historical runtime also tests tamper rejection, STOP around dispatch, provider replay fencing, same-key preservation, audited OBSERVED disposition and stale reservations. Payment-link provenance, broader mixed-language phrasing, transport authentication and repeated-NDR scope remain open.

Phase 02C.1 had a separate read-only review against the accepted checkpoint, using the actual orchestrator and journal with v6 SQLite and synthetic provider responses. The reviewer reproduced two defects. A clear “Please stop calling me” left voice permission active (P1). A revocation during an unserviceable PIN lookup left the address turn without a replayable result (P2). Exact revocation matching and a separate post-await workflow fence corrected them. Independent retesting confirmed the explicit revocation variants and durable PIN result replay. Both successful and failed delayed PIN lookups remained fenced by global STOP, takeover and the deadline. The reviewer found no remaining P0/P1 in the reviewed consent paths. The review generated no external traffic.

## Skills applied

Paths are relative to the installed skill root `~/.codex/skills`.

| Installed path | Application |
| --- | --- |
| `using-agent-skills/SKILL.md` | Local catalog and applicability checks |
| `context-engineering/SKILL.md` | Minimal interpreter context and review brief |
| `constraint-driven-development/SKILL.md` | Zero budget and phase boundaries |
| `architecture-review/SKILL.md` | Single Worker/DO/SQLite authority and pending outcomes |
| `source-driven-development/SKILL.md` | Source order and official/v2 requirements mapping |
| `api-contract-checker/SKILL.md` | Typed TMS payloads, evaluator shapes and link gap |
| `test-driven-development/SKILL.md` | Failing synthetic tests followed by behavior verification |
| `incremental-implementation/SKILL.md` | Separate contracts, dialogue logic, journal integration and runtime checks |
| `security-and-hardening/SKILL.md` | Tenant scope, private payload handling and artifact scan |
| `threat-modeling/SKILL.md` | Stale reply, STOP, takeover and lock boundaries |
| `doubt-driven-development/SKILL.md` | Distinction between synthetic evidence, attribution and actual delivery |
| `code-review-and-quality/SKILL.md` | Fresh-context findings, corrections and retest |
| `documentation-and-adrs/SKILL.md` | Interface and decision records |
| `verification-before-completion/SKILL.md` | Fresh command outputs, inventory reconciliation and archive validation |
| `db-migration-reviewer/SKILL.md` | Additive schema and populated rollback fixture |
| `systematic-debugging/SKILL.md` | Reproduced timing, stale proposal and test fixture failures |

## Known limits and owner decisions

Hosted AI accuracy, incremental utility, latency and quota, private pilot outcomes, actual native sandbox/deployed connectivity, fluent-speaker review, branch coverage and comprehensive distribution/license compliance are **NOT EVALUATED**. The private pilot corpus was used only for aggregate reason-code inspection. Actual delivery, payment and customer contact were outside synthetic evidence. Public API mapping, external delivery deduplication and ops authorization are deferred to their approved phase.

The official TMS material provides no supported payment-link response field or trusted delivery rule for RELAY. The owner accepts withholding unsupported links for synthetic evaluator integration. Report verified prepaid mode separately from payment completion. Any future returned link requires official provenance and separate authorization. Actual voice eligibility, scheduling, delivery and transport remain outside this scope. Repeated-NDR admission remains limited to the first admitted recovery session per shipment and needs Phase 02F review. Preserve current local checkpoint boundaries and obtain owner approval before staging or starting Phase 02D.

## Regression and evidence

The approved baseline included 290 passing tests and 11 Wrangler sessions plus a synthetic private probe. Phase 02C adds 13 unit tests for contact-language rules, explicit field collection, structured input authority, evidenced reason categories and status-specific responses. The final inventory compares suite path and full test name with status for each baseline case. The full runtime opens the exact historical Worker sources and runs the original session sequence, a separate v5 checkpoint, and two conversation-specific sessions.

| Check | Evidence |
| --- | --- |
| `npm run typecheck` | Strict UI, Workers and Node tools TypeScript projects |
| `npm run lint` | ESLint with zero allowed warnings |
| `npm test` | 336 cases across nine files, with all 303 accepted Phase 02C cases preserved |
| `npm run build` | Typecheck and production Vite asset build |
| `npm run test:runtime` | 14 Wrangler sessions plus the synthetic private probe |
| `git diff --check` | Tracked changes pass, with separate whitespace checks for additions |
| `npm audit --json --fetch-retries=0` | Registry advisory counts were zero at each severity. Package and lock manifests are unchanged. |

The audit includes request counts and sanitized transcripts from 35 runtime workflows. Snapshots count shipment, NDR and PIN GETs and POST attempts by scenario, and show consent, workflow, ownership, proposal and command state. Several successful cases assert exact serialized body digests and keyed independent read-back. Separate clean restart checks cover collection, logical confirmation reconstruction, a scheduled reminder, STOP after restart and reconciliation of a seeded in-flight command. Historical tests include an actual Wrangler process kill during a synthetic POST. These results measure conversation and command behavior with controlled provider effects. No real carrier delivery, customer outreach, hosted inference, live grant use, TMS operation or spending occurred.

## Changed-file inventory

| Status | Paths |
| --- | --- |
| Modified | `README.md`, `docs/ai-usage.md`, `docs/command-lifecycle.md`, `docs/requirements-traceability.md`, `docs/verification.md` |
| Modified | `worker/commands/journal.ts`, `worker/tenant/coordinator.ts`, `worker/tenant/schema.ts` |
| Modified | `tests/runtime/commands.ts`, `tests/runtime/fixture.ts`, `tests/runtime/run.ts`, `tsconfig.tools.json` |
| Added | `worker/conversation/contracts.ts`, `worker/conversation/orchestrator.ts`, `worker/conversation/responses.ts` |
| Added | `tests/runtime/conversation.ts`, `tests/unit/conversation.test.ts`, `docs/phase-02c-review.md`, `docs/phase-02d-handoff.md` |

Phase 02C.1 changed 12 of these 19 files relative to the accepted Phase 02C audit. The consent addendum includes their exact paths and the corrective diff.

## Acceptance matrix

Scenario names refer to `tests/runtime/conversation.ts` and the captured `synthetic-workflows.json` in the audit. Historical checks refer to `tests/runtime/run.ts` and the runtime regression output.

| ID | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| C01 | Approved baseline | PASS | Clean start on the accepted Phase 02B SHA. Six baseline commands and accepted audit digests verified. |
| C02 | Authoritative v2 unchanged | PASS | Matching SHA-256 before and after. |
| C03 | Migration ancestry | PASS | Four required `git merge-base --is-ancestor` checks. |
| C04 | Relevant skills | PASS | Skill inventory and actual application above. |
| C05 | Shared internal orchestrator | PASS | Coordinator's four typed RPCs, real runtime fixture and default HTTP 404 controls. |
| C06 | Existing command architecture | PASS | Journal transaction hooks and runtime payload/read-back assertions. |
| C07 | Durable conversation identity | PASS | English duplicate initialization and restart ID. |
| C08 | Tenant and shipment binding | PASS | Unmapped cross-tenant ID, exact typed admission and journal binding controls. |
| C09 | Restart-safe state | PASS | Conversation restart preserves date, deadline and exact prompt. |
| C10 | Reason-specific openings | PASS | English, address, prepaid, refusal and unmapped opening fixtures. Unknown not-ordered provider reason falls back safely. |
| C11 | Duplicate initialization | PASS | English logical opening ID reused. |
| C12 | Admission window | PASS | English duplicate start, address-follow-on and restart deadline assertions. |
| C13 | Deterministic priority | PASS | Mixed STOP, stale reject, pending takeover, injection and unresolved OBSERVED paths. |
| C14 | Safe interpreter integration | PASS | Minimal trusted context, no configured model, strict request and injection controls. |
| C15 | Conservative clarification | PASS | Roman Tamil, unknown intent, ambiguous scheduling and labeled address fixtures. |
| C16 | P2 model limitation | PASS | Phase 02B record and December 24 gate retained. |
| C17 | Date collection | PASS | English and restart date retention. |
| C18 | Slot collection | PASS | English slot prompt, slot rejection and corrected slot payload. |
| C19 | IST and Sunday policy | PASS | Invalid date runtime case and preserved calendar/journal tests. |
| C20 | Reattempt confirmation and execution | PASS | English exact proposal, duplicate confirmation, one exact POST and keyed read-back. |
| C21 | Structured address | PASS | Address fixture with four typed fields. |
| C22 | Text address clarification | PASS | Exact label parser tests and text-based invalid PIN fixture. |
| C23 | PIN serviceability | PASS | Serviceable, unserviceable and unavailable runtime scenarios. |
| C24 | Exact PIN evidence | PASS | Changed PIN reproposal and Phase 02A stale/wrong PIN evidence controls. |
| C25 | Confirmed address write | PASS | Address exact payload and attributed read-back. |
| C26 | COD eligibility | PASS | Uppercase COD and unknown mode fixtures, with existing normalization policy. |
| C27 | Confirmed prepaid write | PASS | COD proposal, confirmation, exact `mode` payload and independent read-back. |
| C28 | Provider payment link provenance | PARTIAL | Unsupported synthetic body link withheld. The owner accepts the unresolved external contract for synthetic evaluator integration. |
| C29 | Truthful payment response | PASS | Verified mode still reports unconfirmed payment. |
| C30 | Not-ordered handling | PASS | Dispute escalates with no proposal or POST. |
| C31 | Explicit refusal distinguished | PASS | Refusal, slot rejection and STOP fixtures. |
| C32 | Confirmed RTO | PASS | Exact refusal reason payload and verified refusal closure. |
| C33 | STOP independent of parcel outcome | PASS | Combined reschedule/STOP generates only consent opt-out. |
| C34 | Immediate suppression | PASS | STOP during PIN validation, rate wait and dispatch. |
| C35 | Scoped TMS opt-out | PASS | STOP sends one exact empty object and independently verifies provider opt-out. |
| C36 | Channel consent | PASS | Explicit text and structured permission, consent-only refusal/revocation, ambiguity controls, durable deduplication, restart, STOP, ownership, expiry and tenant fences. |
| C37 | Scoped confirmation | PASS | Exact prompt ID, revision and expiry binding. Journal tenant and AWB controls remain. |
| C38 | Correction invalidates old proposal | PASS | Compact, ambiguous, Hinglish and PIN correction scenarios. |
| C39 | Stale confirmation | PASS | Stale text and structured confirmations, expiry and independent negative controls. |
| C40 | Duplicate confirmation | PASS | English replay preserves message and command identity and one POST. |
| C41 | Command lock preserved | PASS | OBSERVED blocks a new prepaid action, with retained historical operator controls. |
| C42 | OBSERVED distinct from VERIFIED | PASS | Matching read-back without keyed receipt remains OBSERVED. |
| C43 | Truthful pending | PASS | Processing, WRITE_UNCERTAIN and OBSERVED responses and status rendering tests. |
| C44 | Verified outcome response | PASS | English, address, COD and refusal independent read-back and response usage. |
| C45 | One durable reminder | PASS | Repeated timer reuses identity, with scheduled reminder after restart. |
| C46 | Silence escalation | PASS | CLOSED_NO_REPLY with one internal human-review record and zero POSTs. |
| C47 | Reminder suppression | PASS | STOP after restart with recorded reminder hides it and holds revision under retry. |
| C48 | Takeover fencing | PASS | Collection and in-flight takeover preserve HUMAN_OWNED and suppress automated output. |
| C49 | Structured escalation | PASS | Dispute, unsupported eligibility, PIN failure, expiry, silence and OBSERVED reasons. |
| C50 | English responses | PASS | English end-to-end synthetic transcript. |
| C51 | Hindi responses | PASS | Hindi synthetic scheduling and confirmation. |
| C52 | Hinglish responses | PASS | Hinglish correction, confirmation and exact authorized payload. |
| C53 | Tamil responses | PASS | Tamil and Roman Tamil scenarios. Fluent-speaker review remains unevaluated. |
| C54 | State across language switch | PASS | Tamil slot retains previously collected date and completes the reattempt. |
| C55 | Durable deduplication | PASS | Duplicate confirmation, exact replay after restart and durable STOP completion. |
| C56 | Concurrent input | PASS | Correction/confirmation race, STOP during PIN validation and in-flight suppression. |
| C57 | Restart-safe command integration | PASS | Seeded conversation interruption reconciles same command envelope and single POST. Actual process-kill lifecycle test remains passing. |
| C58 | Synthetic end-to-end workflows | PARTIAL | Workflow and consent restart checks pass. The supported returned payment-link scenario lacks an authoritative provider return shape, an owner-accepted external limitation. |
| C59 | Provider payload correctness | PASS | Exact serialized payload digests and POST path for reattempt, address, prepaid, RTO and opt-out. |
| C60 | Unauthorized provider requests fenced | PASS | Injection, disputes, stale/expired replies, unsupported PIN/mode and STOP before dispatch assertions. |
| C61 | Privacy and secret audit | PASS | Changed-files and archive corpus comparison, targeted runtime credential scans, unchanged interpreter privacy tests. |
| C62 | Baseline tests | PASS | All 290 suite-and-test identities preserved and passing. |
| C63 | New orchestration tests | PASS | Original thirteen orchestration cases plus thirty-three consent unit cases and ten added consent runtime cases and restart verification. |
| C64 | Six regression checks | PASS | Fresh six-command output in audit. |
| C65 | Historical runtime | PASS | Original 11 session sequence and synthetic private probe preserved. |
| C66 | Migration and rollback | PASS | Exact v3, v4 and populated v5 checkpoint migration, v6 collision rollback and command envelope equality. |
| C67 | No confirmed remaining P0/P1 | PASS | Independent repro and retest of old-schedule authorization and pending abuse closure. |
| C68 | Zero spend | PASS | Local fixtures and free advisory scan only. |
| C69 | No hosted inference | PASS | No adapter configured, local configuration and assertions only. |
| C70 | No live provider or customer outreach | PASS | Native transport test intercepts HTTPS. Added conversations execute through the synthetic transport. |
| C71 | Phase boundaries | PASS | Default Worker route negative controls, no staging or later phase implementation. |
| C72 | Phase 02D handoff | PASS | Exact evaluator shapes, internal RPCs, security scope and unresolved decisions documented. |

Totals are **70 PASS, 0 FAIL, 2 PARTIAL, 0 NOT EVALUATED, 0 NOT APPLICABLE** within C01–C72. Evaluations outside that matrix are listed under known limits.
