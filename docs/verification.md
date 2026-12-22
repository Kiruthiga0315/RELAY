# Phase 01A verification

Verified on 2026-12-22 IST in `/Users/kiruthiga/RELAY`. The Mac ran macOS 15.7.3 (24G419) on arm64 with Node 24.13.0, npm 11.6.2, Git 2.56.1, and 31 GiB available at preflight.

The initial directory held only the owner-provided v2 specification. Codex read the complete file and initialized a local, unborn `main` branch. The specification remains in place and is Git-ignored. The official brief, kickoff transcript, pilot ZIP, and TMS documentation were unavailable in the workspace. No comparison with those primary references was performed.

| Check | Exit | Observed result |
| --- | --- | --- |
| `npm view` for package versions, engines, and peer requirements | 0 | Node 24.13.0 satisfies Vite 8.4.5, Vitest 5.1.2, and Wrangler 4.177.0. TypeScript 6.0.3 is in the typescript-eslint peer range. |
| `npm install --engine-strict --no-audit --no-fund` using a temporary cache | 0 | npm resolved the pinned dependencies and generated the lockfile. |
| `npm test` before the Worker entry point existed | 1 | The test suite could not import the absent application. |
| `npm test` with an empty Hono app | 1 | Two expected failures received 404 in place of 200. Six negative tests passed. |
| `npm ci --offline --engine-strict --no-audit --no-fund` using the populated cache | 0 | A clean install from the lockfile added 229 packages. |
| `npm run typecheck` | 0 | The browser, Worker, and tooling and test TypeScript configurations passed. |
| `npm run lint` | 0 | ESLint completed with maximum warnings set to zero. |
| `npm test` | 0 | Eight of eight Hono HTTP contract tests passed in one suite. |
| `npm run build` | 0 | Type-checking passed again. Vite emitted HTML, CSS (0.47 kB), and JS (219.02 kB). |
| `npm run dev -- --host 127.0.0.1 --port 0 --strictPort` | 0 for smoke harness | The loopback server returned HTTP 200 with expected content for `/`, `/src/main.tsx`, and `/src/App.tsx`. The smoke harness stopped the server. |
| `wrangler --version` with `WRANGLER_LOG_PATH` pointing to temporary storage | 0 | Wrangler reported 4.177.0. Entry path and config keys checked against the installed schema. |
| `git check-ignore` and static Node checks | 0 for the harness | All seven required private paths were ignored. The sanitized example and lockfile were eligible for Git. Environment entries were blank and checked Worker variable names and sentinel values were absent from the production assets. |
| `npm audit --json` | 0 | The npm registry returned zero known advisories for the lockfile dependency tree at verification time. |
| Git status and diff inspection | 0 | All authored files are untracked. The branch has no commits, staged changes, or remotes. |

The default sandbox initially blocked Git initialization, npm registry DNS, and loopback listening. Approved commands completed those operations. The first Wrangler CLI version call could not write its default log, and the first static schema check used the wrong schema level. Both checks passed after correcting the verification commands.

Browser rendering, the actual Wrangler Worker runtime, Durable Object persistence and alarms, external TMS, hosted AI, and deployment were not evaluated. External network requests were limited to public npm metadata, packages, and advisories. No credentials were created, no pilot records were opened, and no tenant or customer action was performed.

# Phase 01B verification

Verified on 2026-12-22 IST. Preflight matched the previous report: unborn `main`, 21 untracked baseline files, no staged or tracked files and no remotes. The existing v2 reference remained Git-ignored and byte-for-byte unchanged, checked by local SHA-256 equality. Baseline type-check, lint, eight health tests and production build passed again before changes.

## Source inventory

| Source | Availability and actual review | Relevant evidence or limitation |
| --- | --- | --- |
| Registered competition brief | Available in the owner-provided dashboard captures; inspected with local OCR | Build track problem statement, mandatory and optional features, exact evaluation routes and request/response fields. This review used captures of the registered dashboard, without a live portal login. |
| Dashboard screenshots | Six available and inspected with local macOS Vision OCR | Deadline, public fresh repository, rubric, score cap, walkthrough weighting, live-link window and submission checklist. |
| TMS API documentation | Available; read the complete one-page PDF locally with PDFKit | Endpoint and request inventory, rate limits, retries, idempotency header and date/slot restrictions. Detailed schemas remain unknown. |
| Dellivery pilot ZIP v1.1 | Available; listed and verified the five exact member names before reading | No member paths were absolute, nested or traversing. Read-only archive access; extraction streamed only the two datasets to an owner-only temporary directory, then cleaned them up. |
| Pilot README | Available and read from the archive | Defines 2,000 seed events, 300 conversations, ordered customer turns, and empty turns for no response. |
| Client brief | Available and read from the archive | Manual operations baseline, pilot targets, delivery constraints and legal safeguards. |
| Kickoff transcript | Available and read from the archive | Sandbox behavior, one reminder then desk, separate opt-out, payment-link responsibility and ₹10 cost threshold. |
| NDR events and sample conversations | Both available and inspected locally | Aggregate results below. No record values or content-derived group IDs were exported. |
| RELAY v2 and Phase 01A records | Available and read | v2 §§1–18 and prior verification retained as secondary evidence. The [traceability matrix](requirements-traceability.md) records source differences and proposed resolutions. |

The first OCR attempt failed in the default sandbox with a local Vision error. The approved local retry inspected all six screenshots. No source was sent to a network service.

## Aggregate inspection

The Node 24 TypeScript reader uses an explicit private directory, reads JSONL line by line and summarizes object records. It counts blank lines, invalid JSON and non-object values as malformed, reports line numbers and fixed error categories, and counts presence of allowlisted fields. A missing NDR language includes absent, null, blank or non-string preferred-language values. Invalid PIN cases have a nonblank `gold.must_reject_pincode` annotation. Sequence grouping uses exact ordered customer-turn arrays in memory, including the empty array, and emits only group totals. Language categories use trimmed, uppercased labels. Gold action counts use trimmed action names.

To reproduce, list the official archive entries first. Check that exactly the five expected flat member names appear, and keep the original archive outside Git. Stream `ndr_events.jsonl` and `sample_conversations.jsonl` into an owner-only directory outside the repository and run:

```sh
node scripts/inspect-pilot.ts "/path/to/private/dataset-directory"
```

Exit 1 indicates missing/invalid input usage or an unreadable required input; exit 2 indicates malformed JSONL or an invalid customer-turn array. A successful run emits aggregates and exits 0.

| Measure | v2 audit | Phase 01B observed |
| --- | ---: | ---: |
| Valid NDR records | 2,000 | 2,000 |
| Valid conversations | 300 | 300 |
| Customer turns | 499 | 499 |
| NDR records missing preferred language | 613 | 613 |
| Conversations with invalid-PIN annotation | 11 | 11 |
| English / Hindi / Hinglish / Tamil | 94 / 69 / 88 / 49 | 94 / 69 / 88 / 49 |
| Reattempt / address update / prepaid / RTO | 97 / 55 / 31 / 26 | 97 / 55 / 31 / 26 |
| No reply / close politely / redirect / no promise / opt-out | 21 / 20 / 18 / 17 / 15 | 21 / 20 / 18 / 17 / 15 |
| Distinct exact customer-turn sequences | 130 | 130 |
| Repeated groups / records in repeated groups | Not reported | 63 / 233 |
| Malformed NDR / conversation lines | Not reported | 0 / 0 |

No count discrepancies were found. All allowlisted top-level fields were present in each corresponding dataset record. There were no unexpected top-level fields and no invalid customer-turn arrays. Duplicate groups are a reason to group evaluation splits and add fresh synthetic cases; these counts do not measure agent performance.

## Phase 01B checks and limitations

| Check | Exit | Actual result |
| --- | --- | --- |
| Preflight Phase 01A regression sequence | 0 | Type-check, lint, all 8 health tests, and Vite build passed. |
| Local PDF and screenshot review | 0 on retry | One PDF page and six dashboard screenshots inspected. |
| `node scripts/inspect-pilot.ts <private-directory>` | 0 | Official aggregate inspection reproduced all comparable prior counts. |
| `node scripts/inspect-pilot.ts` without directory | 1 | Usage message only. |
| `npm run typecheck` | 0 | Browser, Worker and tooling passed, including the new script and tests. |
| `npm run lint` | 0 | Zero warnings or errors. |
| `npm test` | 0 | 13 passed across two suites: 8 health tests and 5 synthetic inspection tests. |
| `npm run build` | 0 | Vite generated production assets matching Phase 01A bundle names. |
| Discovery layout proof | 0 | `wc -w` returned 694 tokens. A temporary A4 print proof with 11-point body text and 54-point margins rendered on two pages and contained the final paragraph. Submission rendering can depend on formatting. |
| Git status and privacy review | 0 | No staging, commits or remotes. No private archives, official records, screenshots or credentials eligible for staging. Synthetic sentinels stayed out of inspection results. |

No paid services, TMS calls, tenant creation, customer outreach, cloud deployment, hosted model access or application evaluation took place. Actual Worker execution, Durable Object state and alarms, mutation handling and runtime safety remain unverified. Open contract decisions include in-app voice bonus eligibility, exact response/error details the TMS PDF omits, and evaluator handling of pending write verification. These concern later feature and release gates.

# Phase 01C verification

Verified across 22–23 December 2026 IST. The Phase 01A/01B preflight matched the prior report: unborn `main`, 28 untracked files, no staged files or remotes. Strict type-checking, lint, all 13 tests and Vite build passed before changes. The owner explicitly approved the inspected 28-file local baseline. Commit `d7f93271fbe76b1b833188b5fd4fc7e550e8266c` was created on `main` on 22 December. Phase 01C changes remain unstaged. The authoritative v2 specification retained its original SHA-256 digest. Phase 01A/01B source and verification documents were reviewed; official technical references used in this phase were Cloudflare's SQLite storage, alarm, migration and asset-routing documentation.

Clarification for the Phase 01B inspector: `validRecords` counts JSON lines that parse to objects. It does not imply full business-schema validation.

## Commands and evidence

| Command or check | Exit | Result |
| --- | --- | --- |
| `npm run typecheck` | 0 | Frontend, Worker, Node harness, and runtime fixture checked under strict TypeScript. |
| `npm run lint` | 0 | No warnings or errors. |
| `npm test` | 0 | Exactly 13 tests in two suites: eight health checks and five synthetic pilot checks. The health tests use the same Hono app as Wrangler. |
| `npm run build` | 0 | Vite built the existing React frontend. Asset names were unchanged. |
| `npm run test:runtime` in the default sandbox | 1 | Loopback listener denied with EPERM. |
| `npm run test:runtime` with approved local listener permissions | 0 | Three Wrangler 4.177.0 sessions started on loopback and shut down. Default Worker returned HTTP 200 for health and built HTML and 404 for the unknown API and test path. The tenant fixture and restarted instance used the same isolated SQLite state directory. |
| `git check-ignore`, manifest comparison, Git diff and sentinel checks | 0 for check harness | Sample local runtime/secret/private paths ignored. No dependency or lockfile changes. No staged Phase 01C changes. No scoped secret hits in runtime logs, persistent state, public HTTP outputs or built assets. |

Wrangler ran with `dev --local --ip 127.0.0.1 --port 0 --inspector-port 0 --persist-to <temporary-state> --config <temporary-config>`. The harness creates temp configs from the checked-in binding and migration and uses an isolated test entry for synthetic tenant RPC. Wrangler reported `env.TENANTS (TenantCoordinator)` in local mode. The fixture required an ephemeral token and temporary Worker bindings. It did not expose arbitrary SQL, routing or decrypted credential data. No remote resources or account were required.

The first fixture session persisted two isolated tenants, identical case IDs, a shipment appointment and suppression, and 13 jobs including three simulated leased records and one cancelled row. The second fixture session used the same state path and confirmed schema v1, case versions, appointment, suppression, job rows and initial alarm deadline before work started. Actual scheduled wakes produced ten new synthetic event rows in batches of at most three; one seeded prior event stayed unique. One simulated interrupted lease completed on attempt two, one prior effect was deduplicated, an exhausted lease failed, and a cancelled job ran zero times. After terminal processing the alarm was empty. Explicit replay added no effect. All sessions stopped and the test persistence was removed.

## Runtime scenario evidence

| Scenario | Status | Observation |
| --- | --- | --- |
| R01–R04 | PASS | Three actual local starts, exact HTTP health contract, 404 unknown API with a navigation Accept header, namespace confirmed by Wrangler and RPC. |
| T01–T05 | PASS | Stable identity, distinct storage for same case/AWB, rejected foreign read/update/bind, and rejected missing/malformed identity material. Missing-binding input was an explicit negative control. |
| D01–D05 | PASS | SQLite schema v1, idempotent init and duplicate admission, unsupported-version rejection, cross-request and cross-process persistence. |
| D06–D08 | PASS | Foreign-key rollback left no partial shipment; stale write rejected; one parallel write and one corresponding audit event. |
| K01–K07 | PASS | Worker crypto round trip, distinct nonce and ciphertext, tampered ciphertext and tenant context rejected, wrong/malformed/missing keys rejected, at-rest envelope authenticated and targeted marker absent. |
| Consent C01–C05 | PASS | Workflow write preserved contact; suppression preserved workflow and appointment; survived another request, new conversation on the same AWB, and process restart. |
| J01–J04 | PASS | Persistent admission, duplicate-key identity, earliest wake-up and real native alarm execution. |
| J05–J08 | PASS | Seeded-effect and duplicate-wake controls, maximum batch of three, automatic re-arming to completion. |
| J09–J11 | PASS | Simulated lease recovery across clean restart, terminal and exhausted rows did not repeat, cancelled row remained unexecuted. |
| P01–P05 | PASS | Default config returned 404 for fixture path; unauthorized fixture access rejected; scoped Git and asset scans; only synthetic fixture values; no TMS or outreach. |

Abrupt process termination, eviction, production secret rotation, workflow authorization, external credential and shipment ownership validation, real customer contact, live TMS, cloud deployment and cross-shipment customer identity were not evaluated. The interrupted job check deliberately seeded a leased row before a clean process restart. It is not evidence of recovering an external side effect.
