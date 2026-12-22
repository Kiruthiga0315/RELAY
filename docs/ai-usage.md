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
