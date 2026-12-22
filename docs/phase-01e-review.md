# Phase 01E implementation and review supplement

## Scope and provenance

The Phase 01E implementation adds the encrypted command journal, deterministic authorization, versioned consent, exact idempotent replay, and independent reconciliation. The supplement was received after the original implementation. The skill-assisted pass reviewed and hardened the existing work. Its red/green evidence covers the follow-up corrections.

The review used the approved Phase 01D commit `89144f7b3f20847d8dd8c65a7dd401481d31e508` and the current unstaged Phase 01E working tree. The authoritative v2 file remains unchanged, with SHA-256 `6a8e57bdec38b6287788b12dbb212c2de7950f5d895dd12a37a7fda025d4f2fd`. The ordinary Worker exposes no mutation, command, or authorization proxy. All provider behavior in verification was synthetic.

## Implementation and review findings

The coordinator checks tenant, AWB, proposal revision and exact authorization before admitting an encrypted command. Scheduling and leases survive SQLite restart. A confirmed command has one stable key and an immutable persisted request. An independent GET uses explicit, operation-specific evidence to distinguish an attributable effect, a matching observation, an unresolved result, and evidence of absence. STOP and takeover prevent further dispatch while leaving prior attempts eligible for reconciliation. See the [command state table and verification predicates](command-lifecycle.md) and [original Phase 01E execution evidence](verification.md#phase-01e-verification).

| Finding | Severity and evidence | Correction and verification |
| --- | --- | --- |
| Missing read-back fields, contradictory evidence, or an appointment on an NDR shipment could be treated as absence | Blocking. The adversarial review found that an eligible shipment alone could authorize replay. The isolated policy tests reproduced false `ABSENT` results. | Require explicit, validated negative evidence. A reattempt requires an explicitly null appointment. A keyed receipt contradicting the intended effect remains unresolved. The replay preflight uses the same predicate and original baseline. Focused tests passed. |
| Replay set to READY could strand the first attempt after STOP or takeover | Blocking. A revoked replay could terminate without reconciling the already-sent request. | Revoke replay authority, return to read-only reconciliation, and retain the original command and key. Wrangler regression checks that a delayed first effect verifies with one ordinary POST after STOP. |
| STOP could leave a cancelled or verified case in COMMITTING | Blocking. The Wrangler regression reproduced a cancelled but still COMMITTING case. | Project the journal result to the owning workflow, including the single version advance from STOP. Preserve HUMAN_OWNED and shipment consent. Fixture assertions cover cancellation and subsequent verification. |
| Conflicting receipt identities, or a key added to an old event, could be credited as a new effect | Blocking. The isolated tests reproduced false attribution from an existing event identity. | Compare against all usable pre-dispatch event IDs and reject contradictory IDs in the fresh timeline. A matching old event remains an observation. Focused tests passed. |
| The injected provider could be invoked with an already cancelled signal | Boundary hardening. The isolated synthetic test reproduced one invocation. | Check cancellation before calling the transport. The regression expects no invocation and `not_dispatched`. |

The fresh-context Codex reviewer completed an initial review of the journal, policy and coordinator plus a targeted re-review. The latter surfaced the non-null appointment case, which received its own red/green test. The owner chose the fresh-context Codex review only.

## Critical assumptions and failure behavior

| Boundary | Evidence | Failure behavior |
| --- | --- | --- |
| Tenant, proposal, AWB, command and request binding | Authenticated envelopes and strict input validation, with synthetic cross-tenant and exact-confirmation regressions | Reject foreign, expired, superseded, mismatched, or unauthenticated state |
| Atomic admission, one ordinary command per shipment, and durable recovery | SQLite uniqueness and synchronous transactions; Wrangler duplicate, migration, restart and lease tests | Retain the lock after an uncertain or unattributed effect; stale leases cannot finalize a newer claim |
| STOP and human ownership | SQLite version fences, live-to-the-harness dispatch races, and delayed synthetic read-back | Suppression persists; unstarted ordinary dispatch is cancelled; sent attempts reconcile; HUMAN_OWNED remains unchanged |
| Provider evidence and exact replay | Synthetic provider fixtures, read-back checks and receipt identity tests | Missing, conflicting, unwitnessed or unsupported evidence cannot authorize repeat dispatch; no live replay or provider receipt guarantee |
| Schema migration | Additive v3 migration and historical v1→v2→v3 harness plus forced failure | Roll back a failed migration transaction; v2 refuses the v3 schema after a successful upgrade, so recovery requires a validated snapshot or forward repair rather than a blind code downgrade |

Cloudflare documents synchronous SQLite transactions, rollback on thrown exceptions and at-least-once alarm delivery. Those properties support local admission and recovery. They provide no guarantee of exactly-once execution at the external provider. [SQLite transactions](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#transactions), [Durable Object alarms](https://developers.cloudflare.com/durable-objects/api/alarms/)

## E01–E40 acceptance record

PASS refers to the authorized Phase 01E scope and synthetic verification.

| ID | Status | Evidence |
| --- | --- | --- |
| E01 | PASS | Repository, authoritative v2 and official materials checked. |
| E02 | PASS | Original Phase 01D regression and runtime baseline recorded. |
| E03 | PASS | Phase 01D audit corrections remain in place. |
| E04 | PASS | Explicit workflow transitions. |
| E05 | PASS | Consent, appointment and workflow stay separate. |
| E06 | PASS | Persisted encrypted proposal revisions. |
| E07 | PASS | Exact scoped confirmation. |
| E08 | PASS | Stale, expired and superseded bindings rejected. |
| E09 | PASS | Operation-specific authorization and freshness. |
| E10 | PASS | Eligibility bound to an authenticated shipment GET. |
| E11 | PASS | Persistent SQLite command journal. |
| E12 | PASS | Logical identity persists across restart. |
| E13 | PASS | Original idempotency key reused. |
| E14 | PASS | Exact request bytes in authenticated envelope. |
| E15 | PASS | Atomic duplicate admission and conflict rejection. |
| E16 | PASS | One unresolved ordinary command per AWB. |
| E17 | PASS | Transaction records admission, consumed proposal and workflow. |
| E18 | PASS | Journal-only synthetic mutation path and pre-abort rejection. |
| E19 | PASS | Dispatch revalidates authorization, evidence and lease. |
| E20 | PASS | Durable rate reservation and shared cooldown apply. |
| E21 | PASS | Timeout and ambiguous responses remain uncertain. |
| E22 | PASS | HTTP success requires independent GET evidence. |
| E23 | PASS | Exact operation-specific read-back predicates. |
| E24 | PASS | Existing, recycled and contradictory event identities cannot prove attribution. |
| E25 | PASS | Bounded replay requires explicit absence, with a fresh recheck before dispatch. |
| E26 | PASS | No blind mutation retry. |
| E27 | PASS | Local STOP persists before synthetic synchronization. |
| E28 | PASS | STOP preserves appointments and does not authorize RTO. |
| E29 | PASS | STOP cancellation, replay revocation and in-flight reconciliation exercised. |
| E30 | PASS | Human takeover blocks autonomous dispatch. |
| E31 | PASS | Prior attempts remain eligible for reconciliation after authority is revoked. |
| E32 | PASS | Alarms and bounded lease recovery. |
| E33 | PASS | Command identity and request envelope survive clean and abrupt runtime restart. |
| E34 | PASS | Populated v1→v2→v3 upgrades and transactional rollback. |
| E35 | PASS | Proposal, command and baseline envelopes authenticated and encrypted. |
| E36 | PASS | Scoped runtime and Git privacy checks. |
| E37 | PASS | Existing regressions and supplemental tests pass. |
| E38 | PASS | Review, coverage limits and synthetic evidence documented. |
| E39 | PASS | No live TMS requests, deployments, outreach, publication or paid services. |
| E40 | PASS | Phase 01F remains unexecuted. |

## Skill usage evidence

The session catalog and installed global files identified the following sources. Each listed skill was read in full and applied to the indicated work. No selected name had an alternate copy in this RELAY checkout or the checked `.agents/skills` location. A separately downloaded catalog has no identified RELAY path, so it was outside the comparison.

| Skill | Actual source path | Applied to | Concrete result | Verification |
| --- | --- | --- | --- | --- |
| using-agent-skills | `/Users/kiruthiga/.codex/skills/using-agent-skills/SKILL.md` | Scope and provenance | Selected the nine required skills and three relevant review skills | Paths verified against the session catalog and filesystem |
| constraint-driven-development | `/Users/kiruthiga/.codex/skills/constraint-driven-development/SKILL.md` | Existing quality contract | Preserved strict TypeScript, lint, tests, privacy checks and the existing release boundaries | Diff checked for suppressions, skips and dependency changes |
| source-driven-development | `/Users/kiruthiga/.codex/skills/source-driven-development/SKILL.md` | Durable Object assumptions | Confirmed transaction rollback and at-least-once alarm semantics against Cloudflare documentation | Populated migrations, rollback and alarm recovery tested locally |
| test-driven-development | `/Users/kiruthiga/.codex/skills/test-driven-development/SKILL.md` | Follow-up corrections | Reproduced false absence, false attribution, pre-aborted dispatch and cancelled workflow defects before fixing them | Focused red/green tests and local Wrangler regression |
| incremental-implementation | `/Users/kiruthiga/.codex/skills/incremental-implementation/SKILL.md` | Review changes | Separated evidence and transport fixes from journal workflow and replay changes | Focused tests followed by integrated checks |
| doubt-driven-development | `/Users/kiruthiga/.codex/skills/doubt-driven-development/SKILL.md` | Security-critical assumptions | Fresh-context reviewer flagged evidence, replay and state-projection defects; re-review exposed one remaining appointment gap | Findings reconciled with code and negative tests; owner elected Codex-only review |
| security-and-hardening | `/Users/kiruthiga/.codex/skills/security-and-hardening/SKILL.md` | Trust boundaries | Reviewed authenticated evidence, encrypted state, cancellation, fixed outbound origin and no public mutation surface | Negative-path tests and scoped privacy checks |
| code-review-and-quality | `/Users/kiruthiga/.codex/skills/code-review-and-quality/SKILL.md` | Final diff and unchanged callers | Resolved blocking findings without changing database shape or exposing new APIs | Static review, strict build, lint and focused runtime assertions |
| verification-before-completion | `/Users/kiruthiga/.codex/skills/verification-before-completion/SKILL.md` | Sign-off | Recorded fresh command results and explicit live/coverage limits | See the [verification ledger](verification.md#phase-01e-supplement-verification) |
| db-migration-reviewer | `/Users/kiruthiga/.codex/skills/db-migration-reviewer/SKILL.md` | Migration and rollback | Checked additive migration, populated v1→v2→v3 preservation and downgrade constraint | Wrangler history fixture and forced rollback |
| integration-test-planner | `/Users/kiruthiga/.codex/skills/integration-test-planner/SKILL.md` | STOP and replay scenarios | Used real Durable Objects and an injected synthetic provider for negative and successful paths | Wrangler tests for cancellation, delayed effect and restart |
| documentation-and-adrs | `/Users/kiruthiga/.codex/skills/documentation-and-adrs/SKILL.md` | Lifecycle and report | Updated replay and consent transition decisions in their existing documentation | Cross-checked implementation and verification links |

All selected skills were available. The remaining optional skills were not needed for this scoped review. Frontend, animation, GSAP, Three.js and design services were outside the phase. The constraint skill’s generic intake and tool-install suggestions were superseded by the existing project contract. The incremental skill’s per-slice commit step was superseded by the existing Git approval boundary. No downloaded skill script was executed, no package or scanner was installed, and no source or private data went to an external reviewer. Public framework documentation retrieval was read-only.

**Branch coverage: NOT EVALUATED.** The installed Vitest tree has no coverage provider. The local Node coverage probe did not map the Vitest-transformed TypeScript to the requested source files and emitted an empty file table. Its aggregate percentage is not a measurement. The 95% target remains unverified.

## Owner review and remaining risks

Review the [journal changes](../worker/commands/journal.ts), [evidence policy](../worker/commands/policy.ts), [transport guard](../worker/commands/mutation.ts), [focused regressions](../tests/unit/command-policy.test.ts), and [runtime fixtures](../tests/runtime/fixture.ts). Review required no material deviation from v2. The synthetic gateway now requires explicit null appointment evidence for reattempt replay. A non-null or missing appointment is insufficient for that authorization.

| Severity | Remaining issue | Phase impact |
| --- | --- | --- |
| High for live use | Provider read-back fields, receipt identity and actual key retention remain unverified. Confirm with separately authorized sandbox probes. | Blocks a claim of live safety or compatibility; Phase 01F is unexecuted. |
| Medium | Unresolved ordinary operations retain the AWB lock pending external or human resolution. | Intentional Phase 01E behavior; later resolution must be explicit. |
| Low | Historical migration tests require the approved Git ancestors. Branch coverage remains unmeasured. | No effect on the reproduced local behavioral checks. |
