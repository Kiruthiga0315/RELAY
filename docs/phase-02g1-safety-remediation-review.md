# RELAY Phase 02G.1 safety remediation

## Scope and sources

The follow-up applies the registered M6 STOP requirement, client contact policy and immutable v2 execution specification to the defect documented in the historical [Phase 02G findings](phase-02g-open-findings.md). The official TMS contract governs provider claims. The registered evaluation, pilot brief, specification and sandbox evidence stayed in their local private locations. This evidence covers deterministic local protection using synthetic HTTP and Workerd fixtures.

The lockfile, schema, transport, interpreter, command policy and journal retain their accepted bytes. Main stayed at `51ab913a30ffa3b12093e9ac9058d9bc3f1c00ee`, with parent `0fa54acac894cd5a4f7c6677999a0d0f0d938791`, nine commits ahead of the existing local origin/main and an empty index. The v2 SHA-256 is `6a8e57bdec38b6287788b12dbb212c2de7950f5d895dd12a37a7fda025d4f2fd`. Four migration ancestors remain reachable. Schema v6, disabled customer and evaluator surfaces, and the unset ordinary native mutation flag retain their accepted defaults.

## Root cause and containment

The deterministic recognizer in `worker/conversation/contracts.ts` was limited to anchored local opt-out wording and a narrow separator set. The customer channel and evaluator used those predicates before their ordinary turn gates. A miss reached the shared orchestrator as ordinary text and generated an automated clarification with contact still ALLOWED. RED reproduced this result against the committed source using actual fixture HTTP routes before the production edit.

The shared recognition boundary now handles explicit person-directed cessation and unsubscribe wording and supports additional anchored Roman Hindi and Roman Tamil forms. The mixed recognizer normalizes Unicode, detects sentence and clause boundaries, and checks directive and neighboring context. The existing direct predicate and orchestrator remain the only consent path. The existing journal transaction clears the proposal, draft and timers and persists SUPPRESSED. An already-started command follows its existing independent reconciliation path. No model candidate can independently grant, reverse or revoke contact. The provider opt-out command is a separate effect and no live provider opt-out is claimed.

## Original failures before and after

Each row was executed independently through customer and evaluator HTTP routes.

| Synthetic input | RED, both routes | GREEN, both routes |
| --- | --- | --- |
| STOP, tomorrow afternoon please. | ALLOWED, 1 agent reply, 0 ordinary POSTs | SUPPRESSED, 0 agent replies, 0 ordinary POSTs |
| Please stop contacting me about this shipment. | ALLOWED, 1 agent reply, 0 ordinary POSTs | SUPPRESSED, 0 agent replies, 0 ordinary POSTs |
| STOP, kal evening delivery kar dena. | ALLOWED, 1 agent reply, 0 ordinary POSTs | SUPPRESSED, 0 agent replies, 0 ordinary POSTs |

The first RED run recorded 16 expected failing assertions in the focused unit suite. The HTTP run returned 28 observable rows including the six original failures. GREEN checked persisted contact, customer projection, reply counts and ordinary POSTs. Exact-turn customer replay and stale proposal fencing were tested. The three pairs retained SUPPRESSED after restart and emitted no reminder. The isolated fixture recorded zero outbound escapes.

## Changes for this phase

| Status | Path | Role |
| --- | --- | --- |
| Modified | `worker/conversation/contracts.ts` | Shared deterministic recognition |
| Modified | `tests/unit/conversation.test.ts` | New positive, negative and multilingual behavior |
| Modified | `tests/runtime/run.ts` | Runs new cases and checks log markers and restart |
| Added | `tests/runtime/contact-suppression.ts` | Cross-channel state, reply and write assertions |
| Added | `docs/phase-02g1-safety-remediation-review.md` | Scope, RED/GREEN evidence and execution |
| Added | `docs/phase-02g1-acceptance-matrix.md` | Criteria and residual evidence limits |
| Added | `docs/phase-02g1-independent-review.md` | Independent findings and verdict |
| Added | `docs/day-02-final-closure-assessment.md` | Owner gate and later publication inventory |

## Skills applied

The skill files below were read from the installed `~/.codex/skills/` root. They introduced no new dependencies or tools.

| Installed file | Procedure applied |
| --- | --- |
| `using-agent-skills/SKILL.md` | Inspected installed inventory and applied repository instruction precedence. |
| `source-driven-development/SKILL.md` | Mapped the STOP ownership and competition requirement to the immutable specification, actual routes and provider contract. |
| `constraint-driven-development/SKILL.md` | Fixed a single recognition boundary while retaining schema, interfaces, zero-cost and live-operation constraints. |
| `test-driven-development/SKILL.md` | Ran RED on the committed source before the first production edit and kept existing assertions. |
| `systematic-debugging/SKILL.md` | Traced the route-level miss to direct and mixed predicates before selecting the change. |
| `security-and-hardening/SKILL.md` | Applied strict negative controls, isolated egress, bounded evidence and a privacy review. |
| `code-review-and-quality/SKILL.md` | Inspected the whole patch and requested independent adversarial review. |
| `integration-test-planner/SKILL.md` | Exercised actual synthetic routes and shared state, including restart and proposal fencing. |
| `verification-before-completion/SKILL.md` | Captured fresh command exits, test identity comparisons, and remaining test limitations. |
| `git-workflow-and-versioning/SKILL.md` | Verified index, branch, ancestry, exact inventories and history using read-only Git operations. |
| `architecture-review/SKILL.md` | Preserved shared authorization, suppression, lock and provider boundaries. |
| `browser-testing-with-devtools/SKILL.md` | Attempted the approved disposable Chrome harness with loopback-only networking and kept the result separate from historical browser cases. |

See the [acceptance matrix](phase-02g1-acceptance-matrix.md), [independent review](phase-02g1-independent-review.md), and [closure assessment](day-02-final-closure-assessment.md).
## Follow-up adversarial RED and final verification

Independent checks of intermediate candidates exposed remaining misses with courtesy wording and unrecognized neighboring sentences, plus regressions involving reported multiline text, scoped exceptions and line-wrapped qualifications. Those intermediate candidates were blocked. Tests were added against each failing candidate before correction and retained in the final suite. The latest recognition requires independent context at a soft boundary, keeps scope qualifiers and formatting continuations attached, masks complete quotation/literal spans, and avoids extracting directives from colon-led or explicitly reported blocks.

The resolver is intentionally deterministic. It accepts the tested grammatical forms and distinguishes matched contexts. Unsupported phrasing or materially ambiguous citation/condition scope can remain unresolved. Synthetic phrase tests do not establish open-ended language accuracy or fluent-speaker validation. Existing positive voice permission never overrides global suppression. The write journal retains authority for any already-started effects.

| Focused RED sequence | Unit failures before correction |
| --- | --- |
| Locked original implementation | 16 |
| Polite wording and independent neighboring clauses | 11 |
| Hard-boundary quotation and report attribution | 8 |
| Scoped blocks, independent statements and retained-contact controls | 7 |
| Alternate-channel and conditional framing | 6 |
| Line wrapping and report-scope equivalence | 4 |

The final focused suite contains 149 passing conversation tests, including 103 additions. The final expanded HTTP matrix has 28 inputs per route and 56 cases total. All 34 expected STOP cases returned HTTP 200, SUPPRESSED, zero new agent replies and zero ordinary POSTs. The 22 control observations retained ALLOWED. The original three positive pairs stayed suppressed through restart. The independent review adds separate coverage for both confirmation race orders, pending and uncertain writes, ownership, voice and evaluator STOP after customer dispatch.

## Final regression results

The candidate was tested with a pinned existing dependency tree, disposable data, loopback-only networking and a synthetic provider intercept. The local Wrangler registry bytes were restored after the run. No provider account, paid service or private authorization artifact was used.

| Command | Exit | Seconds | Evidence |
| --- | --- | ---: | --- |
| `npm run typecheck` | 0 | 9 | Application, Worker and tool TypeScript. |
| `npm run lint` | 0 | 2 | No warnings or errors. |
| `npm test` | 0 | 1 | 466 passing in 11 files. JSON reporting also supplied the historical identity comparison. |
| `npm run build` | 0 | 9 | Production assets built locally. |
| `npm run test:runtime` | 0 | 217 | Historical fixtures and migrations, native guard cases and cross-channel safety suite. |
| `git diff --check` | 0 | 0 | Whitespace clean. The added files passed separate no-index checks. |

All 363 historical unit identities survived as canonical file/name/status multisets. The 103 added tests brought the final total to 466 with zero skipped. All 43 accepted integration scenarios survived. Fresh non-browser assertions cover 41, with two historical Chrome-only cases retained. The isolated current browser command exited 1 before readiness. A matching startup probe confirmed sandbox denial of Crashpad settings writes and singleton socket-directory creation. Fresh Chrome remains NOT EVALUATED. The full suite tested the isolation boundaries without loosening the platform sandbox.

The 69 native runner identities and 38 native activation identities and decisions matched the accepted archive. All 57 complete synthetic write-back records matched their per-S01–S13 historical multisets, with harmless concurrency ordering permitted. Caps remained eight starts, one intercepted POST and three read-backs. No automatic second POST or outbound escape occurred. Populated migrations and injected rollbacks through v6 passed. No dependencies were installed or changed.
