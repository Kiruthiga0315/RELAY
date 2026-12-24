# RELAY Phase 02A application integration readiness review

## Executive summary

**Phase 02A: COMPLETE. Phase 02B: CONDITIONALLY READY for owner review.** The foundation now supports a gated ordinary native HTTPS transport, normalized provider payment modes, durable audited OBSERVED resolution, a strict shipment-admission cutoff and one-use rate reservations with final egress guards. Public routes remain unchanged. Real sandbox and deployed native connectivity remain NOT EVALUATED. The phase used synthetic test providers exclusively and retained the existing dependency tree and Git history.

## Starting checkpoint and authoritative requirements

Local main began at `a29cb7ac2c6d17dbf4402d6d9c85f3c35d7a982d` with an owner-modified, unstaged Phase 01H report only. The remote was the approved owner repository, verified public via a read-only metadata lookup. The authoritative v2 SHA-256 was `6a8e57bdec38b6287788b12dbb212c2de7950f5d895dd12a37a7fda025d4f2fd`; it remained unchanged.

The original registered competition dashboard, official TMS PDF, client brief and kickoff were locally inspected with the Day 01 reports, handoff, lifecycle, architecture and traceability. The PDF establishes the fixed HTTPS origin, Bearer header, 30 RPM per key, Retry-After, paginated GET and documented write paths and request values, including lowercase outbound `prepaid`. The client requirements prohibit double scheduling, unauthorized contact and sensitive data in AI logs. The v2 specification and Day 02 handoff establish the deterministic journal and independent read-back, and the owner Phase 02A mandate supplies the seven-minute admission cutoff and strict phase scope. The public evaluator contracts remain reserved for subsequent approved work.

The owner explicitly approved two distinct resolutions, ACKNOWLEDGE_AND_RETAIN_LOCK and AUTHORIZE_LOCK_RELEASE, conditional on trusted operator identity, validated shipment-specific evidence, immutable historical execution, exact versions, atomic audit and lock behavior, no automatic mutation, and a fresh authorization for any later command. The implementation follows this decision. No unresolved substantive conflict required changing the authoritative specification.

## Preflight

- Verified local repository identity, main/HEAD, origin, owner modifications, ignored local v2, environment and runtime-state paths, and reachable ancestors `82a28c7e366ecefcfdb90d4d1c9c06404729362a`, `89144f7b3f20847d8dd8c65a7dd401481d31e508`, `7dcdb349f229275b3f34954becb212fcf80eb4e4`, `e7d9741ffb518bbbdc08711fb55d5e630d17d15c`.
- Node 24.13.0, npm 11.6.2 and Wrangler 4.177.0 match the historical pinned environment. Package scripts and synthetic runtime fixture boundaries were inspected before execution.
- Baseline `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `git diff --check` each exited 0; 84 tests across five files. Initial `npm run test:runtime` exited 1 due to OS sandbox `listen EPERM` on 127.0.0.1. The same unmodified baseline then passed with approved loopback execution; six Wrangler sessions plus synthetic probe were successful. No live grant was loaded or consumed.
- Initial focused Phase 02A regression reproduced 11 failures in 15 tests for uppercase payment mode, unsupported field handling and stale reservation use. The targeted correction passed all 15. The runtime iteration also exposed a SQLite cursor accounting issue (`rowsWritten` can include index writes); the reservation update now uses the returned row identity. A focused command-policy rerun passed.

## Changes and architectural decisions

| Workstream | Requirement, defect and correction | Source and evidence |
| --- | --- | --- |
| A1 agent policy | Draft owner-approved policy became concise repository instructions for source precedence, deterministic authority, safety, phase approval, genuine history and reproducible evidence. | `AGENTS.md`, `docs/proposed-agent-policy.md`. |
| A2 native path | Normal Worker previously disabled mutation transport. Explicit server-only `TMS_MUTATIONS_ENABLED=true` selects native fetch at the official origin, with disabled admission by default. Synthetic and sandbox bridge injection remain isolated. Manual redirects, one POST, exact key/body, sanitized failure and independent read-back preserved. | `worker/tenant/coordinator.ts`, `worker/commands/mutation.ts`, `worker/tms/transport.ts`; existing TMS/command policy suites and native Wrangler fixture. Real TLS untested. |
| A3 OBSERVED | Previous partial unique index permanently held OBSERVED without resolution. Signed short-lived actor/tenant grant, exact command/AWB/fence/case version, encrypted reason, original-record acknowledgment and latest trusted review for release. Release updates audit, lock, stale proposals and versions atomically. Historical status/key/evidence remain immutable. | `worker/commands/operator.ts`, `worker/commands/journal.ts`, `worker/tenant/schema.ts`; synthetic authorized, negative, concurrent, stale, duplicate and restart scenarios. No public API. |
| A4 normalization | Historical uppercase COD failed lowercase eligibility. Provider schema canonicalizes only case variants of COD and prepaid; unsupported/null/empty/wrong-type values disappear from the supported domain. No whitespace trim, aliases or outbound payload changes. | `worker/tms/contracts.ts`, `tests/unit/phase-02a.test.ts`; 13 explicit payment-mode cases. |
| A5 cutoff | Earlier age checked mainly at command step. v5 fixes the first shipment admission deadline (420,000 ms), inherited for later conversations. Equality expires. Proposal, confirmation, queued preflight, final POST authorization and workflow starts are fenced. A durable distinct reconciliation bound preserves time for prior sends; retain old command-age window with minimum 45 seconds after dispatch intent. | Coordinator, schema and journal; exact before/at/after case cutoff, queued cancellation, in-flight GET after expiration, restart and populated migration tests. No automatic reset or RTO. |
| A6 egress | GET reservation was previously checked before an asynchronous microtask. Every admitted reservation now has a local one-use consumption capability bound to its budget storage, rechecks cooldown/freshness (250 ms), and updates the durable timestamp at actual fetch invocation. Requests retry only within deadline and egress authorization. Unused charges remain. | `worker/tms/rate-limit.ts`, transport, journal, mutation; rolling-window, rate-restart, deadline, cancellation, pagination, stale/consumed and cooldown revocation tests. |
| A7 STOP/takeover | Stale preflight and PIN lookup could issue extra GET after revocation. Ordinary egress checks current version, consent, ownership, shipment conflict and cutoff before fetch. Human-owned shipment workflow projection/updates stay fenced. STOP explicitly retains already-sent reconciliation and its distinct opt-out intent. | Journal/coordinator, existing command alarm tests, independent delayed GET/STOP reproduction and 02A authorization-change retry tests. No implicit RTO. |
| A8 integration | Existing trusted interfaces preserved; `commandStatus` adds fence/lock status; two new trusted resolution RPCs require operator grants. | [Handoff](phase-02b-handoff.md), unchanged public Hono entry. |

The security design retains tenant-specific SQLite and credential derivation. The trusted operator signer must authenticate the human and issue the HMAC grant server-side using a separate key. The signed identity is not caller-asserted without verification. Tenant, shipment, command, fence and current conversation version must match. Fresh evidence is obtained using the same tenant's independent shipment GET and stored under an opaque review ID with encrypted summary. A failed, pending or newer contradictory review invalidates an earlier positive reference. Acknowledgment may reference the original durable OBSERVED record and keeps the lock. Release requires the latest matching positive review by that actor within 60 seconds. The index continues to hold NEEDS_HUMAN/unresolved commands. The v5 trigger rejects unaudited updates releasing a lock.

Schema v5 was necessary to model admission independently from command timestamps, provide persistent reconciliation bounds, and retain resolution and review records without falsifying the historical command. The transaction preserves existing ciphertext, versions, projection cursors, unique logical IDs, rate state and audit rows. Historical v3→v4 SQL is preserved. v5 changes the partial unique index to exclude only resolved-and-released OBSERVED rows; no historical row is automatically released. Failure rolls back the migration. Opening a successful v5 database under older code is unsupported; retain a compatible build and preserve state. The local historical runtime proves populated v3→v4 and populated v4→v5, and the independent review additionally fault-injected a late schema failure into an in-memory SQLite v4 fixture.

## Selected installed skills

All named skills used were discovered at the following installed home-relative paths. Their instructions were opened from the installed files. No untrusted skill script or new dependency was installed. Exact paths use `~` for the current user's home.

| Installed path | Application |
| --- | --- |
| `~/.codex/skills/using-agent-skills/SKILL.md` | Select context, implementation, security and review skills by phase. |
| `~/.codex/skills/context-engineering/SKILL.md` | Source hierarchy, previous evidence inventory and phase boundary. |
| `~/.codex/skills/constraint-driven-development/SKILL.md` | Explicit zero-budget, no live calls, deterministic authority and fail-closed requirements. |
| `~/.codex/skills/architecture-review/SKILL.md` | Preserve trusted RPC/tenant journal boundaries and avoid new public routes. |
| `~/.codex/skills/source-driven-development/SKILL.md` | Compare source, official PDF, original customer requirements and prior evidence. |
| `~/.codex/skills/api-contract-checker/SKILL.md` | Verify origin, methods, exact outbound body and typed normalization. |
| `~/.codex/skills/test-driven-development/SKILL.md` | Red/green focused transport and normalization regression; preserve baseline assertions. |
| `~/.codex/skills/incremental-implementation/SKILL.md` | Implement and verify small contract, rate, schema, authorization and runtime increments. |
| `~/.codex/skills/security-and-hardening/SKILL.md` | Secret-safe errors, operator signer boundary, audit encryption, origin and tenant protections. |
| `~/.codex/skills/threat-modeling/SKILL.md` | Stale evidence, cross-tenant grants, stale queued work and trust-boundary negative checks. |
| `~/.codex/skills/db-migration-reviewer/SKILL.md` | Atomic v5 migration, historical populated chain and rollback. |
| `~/.codex/skills/systematic-debugging/SKILL.md` | Diagnose loopback EPERM and SQLite reservation cursor behavior using targeted synthetic runs. |
| `~/.codex/skills/doubt-driven-development/SKILL.md` | Reproduce adversarial cases and verify late boundary semantics independently. |
| `~/.codex/skills/code-review-and-quality/SKILL.md` | Read-only independent review and corrected-snapshot rechecks. |
| `~/.codex/skills/documentation-and-adrs/SKILL.md` | Record migration, owner decision, transport, evidence and timing boundaries. |
| `~/.codex/skills/verification-before-completion/SKILL.md` | Fresh full command results, expanded inventories, final diff and audit archive. |

No selected skill was missing. Dependency-risk-audit was unnecessary because no dependency changes were introduced; the free online advisory check was still performed.

## Independent adversarial review

A distinct read-only Codex reviewer inspected actual source and reproduced defects with synthetic Node SQLite, direct journal and intercepted transport experiments. The reviewer did not edit files or make live requests.

| Finding | Severity | Reproduction and correction |
| --- | --- | --- |
| Old positive OBSERVED review accepted after later conflicting evidence | P1 | Independent actual journal test observed positive OBSERVED then ABSENT, yet old reference released. Persist review attempt at start, require latest record with matching evidence, reject old references. Recheck passed. |
| Concurrent review could complete out of order and allow an invalid positive reference | P1 | Suspended older GET completed negatively after newer positive read; release succeeded in intermediate code. Serialize active reviews with pending bound and latest-attempt authorization; reviewer retested REVIEW_IN_PROGRESS and later negative evidence denying release. |
| STOP during proposal shipment GET still permitted PIN egress; preflight retry could outlive authorization | P1 | Delayed shipment read followed by STOP yielded one PIN call in prior code. Propagate trusted egress predicate to every GET/PIN/retry. Reviewer verified PIN egress zero after STOP and suppressed contact preserved. |
| Final read cutoff evaluation order | P1 | Fourth admission callback advanced controlled clock to exact deadline; fetch ran at equality in intermediate code. Final time/abort check after predicate, and SQL-derived mutation cutoff evaluated before final clock comparison. Reviewer retested TIMEOUT and zero fetch. |
| Native helper callback default and dormant disabled admission | P2 | Mandatory mutation admit callback; reject ordinary confirmation if no authorized transport available. Current default remains disabled, no public route. |
| Lifetime of first AWB recovery window | P2 | Conservative no-reset policy across later conversations. A genuinely new NDR on same AWB will need a separately authorized admission design. |
| Actual HTTPS network/TLS and provider semantics | P2 | Synthetic interception proves request contract and runtime, but actual native sandbox/deployment, live response shapes and provider key retention remain unmeasured. |

Independent corrected-source verdict: no confirmed P0/P1 defects remained. The reviewer also checked initial egress versus uncertain results, tenant grant binding, no automatic replay, historic evidence and lock retention, migration rollback and production/test boundary. The targeted private bridge deficiencies from Day 01 remain outside this phase; no private-probe live execution occurred.

## Verification and privacy

The authoritative baseline and final test inventories were independently expanded using the JSON test reporter. The exact 84 baseline case names remain present, with 18 additional passing cases across a sixth test file. Final runtime covers the original six loopback sessions, three populated migration-chain sessions and two native-path sessions (11 Wrangler sessions), plus the synthetic private probe. All session data was synthetic and temporary. The local runtime scans generated credential markers in state, logs and browser assets.

A local Git-visible file scan compared 7,603 unique private field values drawn from pilot identifiers, phones, names and address fields without exporting values. No matching paths and no credential pattern candidates were found. No relevant live secret environment variable was present. Configuration contains blank example names. The historical Phase 01H actual-known-secret audit remains historical evidence. Ignore protections remain effective and all new files were inspected. No live provider calls, provisioning, deployment, paid service, real messaging or asset submission occurred. Additional expenditure ₹0. The manifest and lockfile are unchanged. The free online `npm audit --json --fetch-retries=0` initially failed due to network DNS sandbox restriction, then succeeded with 0 reported advisories across 307 dependencies (4 prod, 302 dev; counts can overlap). This assesses the registry advisory query scope only. Branch coverage NOT EVALUATED. Comprehensive distribution/license compliance PARTIAL.

## Regression commands and results

| Command | Baseline exit | Final exit | Evidence |
| --- | --- | --- | --- |
| `npm run typecheck` | 0 | 0 | Strict application, Worker and tool configurations. |
| `npm run lint` | 0 | 0 | ESLint zero warnings/errors. |
| `npm test` | 0 | 0 | 84 baseline and 102 final passing tests, 18 added. |
| `npm run build` | 0 | 0 | Typecheck and Vite bundle. |
| `npm run test:runtime` | 1 (loopback sandbox), retry 0 | 0 | Historical scenarios plus populated v3→v4→v5, native HTTPS-path interception and restart. |
| `git diff --check` | 0 | 0 | Local diff whitespace check. |

Original test updates are limited to the mandatory single-use reservation/dispatch dependency double, canonical literal fixture types, migration version expectations and the explicit independent reconciliation deadline fixture. The original assertion purposes and expanded case inventory are preserved. The actual V3/V4 fixtures are materialized from the genuine Git ancestors; no history was rewritten or fabricated.

## Phase 02A acceptance matrix

| ID | Acceptance criterion | Status | Evidence |
| --- | --- | --- | --- |
| A01 | Approved baseline verified | PASS | Exact HEAD `a29cb7a`, main, six baseline checks passed after loopback retry. |
| A02 | Authoritative v2 digest unchanged | PASS | SHA-256 matched before and after. |
| A03 | Required migration ancestry preserved | PASS | All four `git merge-base --is-ancestor` checks passed; populated historical runtime confirms reachability. |
| A04 | Existing owner changes preserved | PASS | Phase 01H private creation, push, inventory and clone chronology retained; public status clarified. |
| A05 | Relevant installed skills read and applied | PASS | Exact installed paths and decisions recorded above. |
| A06 | AGENTS.md aligned with approved policy | PASS | Root policy based on proposed policy and explicit phase constraints. |
| A07 | Native Worker transport boundary preserved | PASS | Coordinator selects native fetch only with approved origin and enabled flag; native fixture exercises that branch. |
| A08 | Synthetic HTTPS/fetch contract verified | PASS | `tms.test.ts`, `command-policy.test.ts`, native-path intercepted HTTPS origin and exact request tests. |
| A09 | Authentication and origin protections verified | PASS | Unit pinned-origin, manual redirect, Bearer-header, invalid credential and URL tests; operator grant negatives. |
| A10 | Timeout and cancellation behavior verified | PASS | Original read deadline, AbortSignal and mutation timeout tests plus 02A cutoff tests. |
| A11 | No blind mutation replay | PASS | One POST tests, lost-response and SIGKILL read-back, native replay denied. |
| A12 | Production isolation from test bridge | PASS | Default Worker unknown/mutation/runtime paths return 404; explicit transport modes and separate probe entry. |
| A13 | OBSERVED remains distinct from VERIFIED | PASS | Runtime native audit records original OBSERVED status/evidence and envelope digest before/after resolution. |
| A14 | Human resolution authorization enforced | PASS | Invalid signature and wrong tenant grant denied, signed internal operator resolves. |
| A15 | Human resolution audit evidence durable | PASS | Runtime restart verifies both stored dispositions, original digest and lock marker. |
| A16 | Tenant and shipment binding enforced | PASS | Exact grant tenant, wrong AWB, command state and command fence negative controls. |
| A17 | Resolution concurrency and idempotency verified | PASS | Concurrent ack/release exactly one winner; stale duplicate denied; independent concurrent review reproduction fixed. |
| A18 | Shipment lock behavior safe and atomic | PASS | Ack keeps lock, release requires latest positive review; contradictory review denies old ref; partial unique index and guard trigger; atomic audit update. |
| A19 | No automatic mutation following resolution | PASS | Two original POSTs retained after release/old duplicate; stale competing proposal denied; fresh proposal alone sends nothing, fresh confirmation admits separate command. |
| A20 | COD and supported provider values normalized | PASS | Phase 02A uppercase/lowercase/mixed COD and prepaid tests. |
| A21 | Unknown provider values fail closed | PASS | Unknown, empty, null, object, number and whitespace variant fail payment eligibility; outbound remains `prepaid`. |
| A22 | Seven-minute deadline durable | PASS | v5 recovery window table check; native runtime before/at/after boundary. |
| A23 | Deadline survives restart | PASS | Same deadline persists on new conversation and native runtime restart; v4 migration inherits oldest case timestamp. |
| A24 | Stale jobs cannot bypass deadline | PASS | Queued confirmation across cutoff cancels with zero POST; lease and final egress checks; prior expired lease recovery tests. |
| A25 | In-flight reconciliation semantics preserved | PASS | Native synthetic POST started pre-cutoff reconciles VERIFIED after cutoff; original in-flight STOP/takeover and SIGKILL tests preserved. |
| A26 | Rate reservation expiry enforced | PASS | Synthetic stale/consumed/cooldown-revoked reservation controls, final egress clock test and durable consumption. |
| A27 | Per-key isolation and cooldown preserved | PASS | Original 27-of-36 concurrent admissions, 30 inclusive rolling boundary, separate keys, cooldown restart and fresh one-use test. |
| A28 | Deadlines propagate through provider operations | PASS | Passed through proposal, preflight and reconciliation GETs; unit pagination cutoff, retry and final microtask tests. |
| A29 | STOP fences undispatched automation | PASS | Existing STOP-before dispatch, replay invalidation, STOP during in-flight, independent stale PIN egress correction. |
| A30 | STOP never implicitly authorizes RTO | PASS | Existing explicit-refusal RTO eligibility and STOP opt-out history tests; independent state axes. |
| A31 | Human takeover fences automation | PASS | Existing takeover after proposal/before confirmation and during POST tests, sibling workflow/project fencing. |
| A32 | Existing 84 baseline tests preserved | PASS | Expanded JSON case inventory compared 84→102, no missing names. |
| A33 | New targeted tests pass | PASS | 18 new Vitest tests, plus native runtime scenarios. |
| A34 | All six regression checks pass | PASS | Full final commands above each exit 0. |
| A35 | Existing migration verification passes | PASS | Historical v1→v2→v5, populated v3→v4, clean/crash recovery and rollback cases. |
| A36 | New migration verified | PASS | Populated v4→v5 native SQLite runtime, forced rollback, independent actual SQLite collision test. |
| A37 | No confirmed P0/P1 defects remain | PASS | Read-only independent corrected-source verdict and reproductions above. |
| A38 | Privacy and secret audit passes | PASS | 7,603 private field comparisons no matches, Git-visible pattern scan clear, runtime secret markers absent, ignored private files. |
| A39 | Zero additional expenditure | PASS | Existing local tools and free read-only advisory/metadata queries only; ₹0. |
| A40 | No unauthorized live provider operation | PASS | No real TMS call or local grant consumption; synthetic transport/probe exclusively. |
| A41 | Documentation and traceability updated | PASS | Review, handoff, lifecycle, README, verification, AI usage and traceability. |
| A42 | Phase 02B readiness assessed | PASS | CONDITIONALLY READY, owner review and later distinct live verification gates remain. |
| A43 | Phase 02A scope boundaries preserved | PASS | No AI/orchestrator/evaluator/UI/voice/deployment or public mutation. |
| A44 | Publication status documentation corrected | PASS | Public metadata read-only check; historical private chronology preserved, 19 PASS and one PARTIAL historical Phase 01H. |
| A45 | Actual native sandbox connectivity (out-of-phase observation) | NOT EVALUATED | Separate live approval required. |
| A46 | Actual deployed Worker connectivity | NOT EVALUATED | No deployment. |
| A47 | Source-level branch coverage percentage | NOT EVALUATED | Coverage instrumentation not run. |
| A48 | Comprehensive distribution and license compliance | PARTIAL | Historical metadata/advisory evidence preserved; no broad distribution assessment. |

Matrix totals: 44 PASS, 0 FAIL, 1 PARTIAL, 3 NOT EVALUATED, 0 NOT APPLICABLE. A45–A48 are measured limitations beyond mandatory Phase 02A implementation gates.

## Changed-file inventory

All changes remain local and unstaged. The authoritative spec, manifests, historical commits, private records and normal HTTP route entry are unchanged.

- `.env.example`
- `AGENTS.md`
- `README.md`
- `docs/ai-usage.md`
- `docs/command-lifecycle.md`
- `docs/phase-01h-publication-review.md`
- `docs/phase-02a-review.md`
- `docs/phase-02b-handoff.md`
- `docs/requirements-traceability.md`
- `docs/verification.md`
- `tests/runtime/fixture.ts`
- `tests/runtime/run.ts`
- `tests/unit/command-policy.test.ts`
- `tests/unit/phase-02a.test.ts`
- `tests/unit/tms.test.ts`
- `worker/commands/journal.ts`
- `worker/commands/mutation.ts`
- `worker/commands/operator.ts`
- `worker/tenant/coordinator.ts`
- `worker/tenant/schema.ts`
- `worker/tms/contracts.ts`
- `worker/tms/rate-limit.ts`
- `worker/tms/transport.ts`

## Owner decisions and next action

The required Phase 02A OBSERVED disposition policy was explicitly approved and is implemented. No further Phase 02A owner decision remains. Future real native sandbox operations, deployment, operation grants, external review, Git staging/commit/push and Phase 02B each retain their applicable approval boundary. Scorer treatment of pending/observed outcomes, live provider response semantics and a future new-NDR admission for an expired AWB remain later decisions.

Proposed commit message `feat: harden RELAY application integration foundation`. No commit or push was performed. Stop at this phase and await owner review.
