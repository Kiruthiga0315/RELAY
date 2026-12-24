# AI usage

## 2026-12-22 · Phase 01A

OpenAI Codex read the owner-provided Phase 01A mandate and v2 specification, inspected the environment, initialized local Git, and built the TypeScript foundation. It authored the frontend, Hono handler, contract tests, toolchain and Worker configuration, ignore rules, sanitized environment example, README, architecture baseline, and verification and AI usage records. npm generated the lockfile.

[Verification](verification.md) records the checks Codex performed and their observed outcomes. Actual Worker execution, Durable Objects, live TMS, AI, and deployment remain unverified.

Owner review is pending.

## 2026-12-22 · Phase 01B

OpenAI Codex inspected the owner-provided v2 specification, registered dashboard captures, TMS PDF and pilot archive locally. It drafted discovery, traceability, TMS and evaluator contracts, security policy and safety invariants, and refined `ARCHITECTURE.md`. It added `scripts/inspect-pilot.ts` and `tests/unit/pilot-inspection.test.ts`, expanded tooling checks to cover the script, and appended [verification](verification.md). No project dependencies changed.

Verification covered aggregate reproduction from private files, five synthetic inspector tests, the eight Phase 01A health tests, a two-page A4 discovery proof, strict type-checking, lint, production build and Git privacy checks. No official customer records were copied into the repository or sent to external services. Application and integration behavior beyond the Phase 01A health handler remains untested. Owner review for Phase 01B is pending.

## 2026-12-22–23 · Phase 01C

OpenAI Codex reviewed the v2 specification, Phase 01A/01B baseline and Cloudflare documentation. After explicit owner approval it created local baseline commit `d7f9327`. It implemented the Worker binding and schema, credential derivation and encrypted persistence, shipment-level consent, atomic case updates, synthetic jobs and alarms, and a separate Wrangler runtime test harness. It updated the README, architecture, security, safety and verification records. No dependencies changed.

Codex verified strict type-checking, lint, the 13 existing tests, Vite build, actual local Worker execution, SQLite isolation, clean-restart persistence, scheduled alarm effects, duplicate and interrupted-job recovery, and targeted credential-marker scans. No live TMS or production infrastructure was used. Owner review of Phase 01C changes is pending; only the Phase 01A/01B baseline was approved for commit.

## 2026-12-23 · Phase 01D

OpenAI Codex rechecked the v2 specification, official TMS PDF, and client materials. After owner approval it committed the exact Phase 01C checkpoint as `82a28c7`. It added the GET-only TMS client, validated contracts and prepared writes, resilient transport, durable rate accounting and cooldown, schema v2 migration, synthetic Vitest tests and local Wrangler migration and restart coverage. It updated architecture, setup, API evidence, safety, security and verification documentation. No dependencies changed.

Verification covered 56 Vitest tests, strict TypeScript, lint, Vite build and four Wrangler loopback sessions with injected synthetic responses. It exercised migration preservation, forced migration rollback, real rate-state restart, and the virtual rolling-minute boundary. No external credential validation occurred and live TMS compatibility remains unevaluated. Owner review of Phase 01D is pending.

## 2026-12-23 · Phase 01E

OpenAI Codex inspected the Phase 01D baseline and official materials, and created the owner-approved local checkpoint `89144f7`. It applied the Ponytail skill to reuse the existing SQLite coordinator, alarm, TMS contracts, encrypted credential boundary and rate limiter. It added a focused deterministic policy, encrypted command journal, synthetic dispatch and reconciliation, non-destructive application schema v3, and unit and Wrangler integration coverage. No dependencies changed.

Verification used synthetic data and a test-only provider. It exercised scoped authorization, STOP and takeover, reconciliation and controlled replay, both historical SQLite migrations, clean restart, and a controlled abrupt exit during a synthetic POST. No live TMS request or external customer or deployment action occurred. Owner review of the unstaged Phase 01E changes is pending.

### Phase 01E skill-assisted supplement

Codex applied the requested skills during a post-implementation review. It obtained a fresh-context read-only Codex review and a targeted re-review, reproduced defects before fixing them, and reran local verification. The owner chose Codex-only review. The [review report](phase-01e-review.md#skill-usage-evidence) records verified source paths, concrete results, intentional skips, instruction conflicts and remaining limits. No external reviewer, downloaded skill script, coverage dependency or paid service was used.

## Phase 01F sandbox verification

Codex inspected the official local contract and used the requested engineering skills for focused regressions, workflow version fencing, bounded quota deferral and the local sandbox capability. Fresh-context Codex review identified replay-marker and bridge cancellation issues that were corrected before replay. The owner approved provisioning, the locally audited checkpoint, the exact reattempt and the separate replay. The recorded result distinguishes intended provider state from command attribution. [Skill paths, contributions and evidence](phase-01f-review.md#skill-usage-and-owner-review)

## Phase 01G foundation audit

Fresh-context Codex reviewers independently inspected source and tests for authorization, recovery, private bridge safety and reproducibility. The review identified P2/P3 risks and no confirmed P0/P1 Day 01 defect. A local synthetic populated-v3 migration and rollback test addressed a missing evidence path. The audit added documentation and the proposed agent policy. The owner authorized the Phase 01F checkpoint; Day 02 implementation remains unstarted. [Findings and skill usage](phase-01g-review.md)

## Phase 02A integration readiness

Codex checked the approved commit and digest, original TMS and client requirements, Day 01 evidence, and installed engineering skills. The owner explicitly approved the two audited OBSERVED dispositions. Codex added focused normalization, deadline and egress regressions; implemented the guarded native path, migration and internal resolution; and exercised synthetic Worker paths. A fresh-context read-only Codex reviewer independently reproduced stale evidence release, concurrent review ordering, stale preflight/PIN egress and a cutoff evaluation-order defect. These were corrected and independently retested. No private data was sent to a hosted model or external reviewer. No live TMS, deployment, paid service, Git commit or push occurred. See [review](phase-02a-review.md) for exact verification and acceptance evidence.

## Phase 02B semantic interpretation

Codex implemented and tested the local semantic interpreter, model-boundary masking, fixed input frames, strict candidate schema, one bounded repair and fallbacks. A separate read-only Codex reviewer independently reproduced and checked corrections for privacy and semantic defects using synthetic inputs. The evaluation records local seed/novel paraphrase results separately from synthetic adapter conformance. No hosted inference, downloaded weights, live TMS or private pilot input was used. See the [Phase 02B review](phase-02b-review.md).

## Phase 02B targeted AI utility review

Codex replayed the 37 novel synthetic cases through the existing interpreter with an instrumented synthetic adapter. Twenty cases returned locally and 17 privacy-gated cases included one correct clarification and 16 structurally unreachable intent misses. The adapter received zero calls. The baseline and architectural upper bounds were identical for intent (21/37), date expression (9/13) and slot (9/13). Actual hosted model accuracy remains **NOT EVALUATED**. The open P2 limitation and the deferred integration gate are recorded in the [Phase 02B review](phase-02b-review.md#owner-acceptance-and-targeted-ai-utility-addendum) and [Phase 02C handoff](phase-02c-handoff.md#deferred-december-24-model-integration-gate).

## Phase 02C deterministic orchestration

The conversation orchestrator invokes the existing interpreter with a trusted expected field, current proposal category when applicable, language preference, NDR reason category and reference time. It uses local, typed clarification whenever meaning or a required field is unresolved. Protected address fields are handled on the server and remain outside model inputs. Proposal selection, confirmation, provider access and rendering remain deterministic. No model adapter was configured or invoked. Phase 02B's P2 fixed-frame capability limitation and December 24 model-integration gate remain open.

## Phase 02D evaluator

The evaluator adapts HTTP requests to the existing deterministic conversation orchestrator. Model schemas, privacy screening and mutation authority are unchanged. The adapter interprets affirmative syntax locally for transport safeguards and adds a proposal-specific code only where exact retry context is unavailable. No hosted inference was used.
