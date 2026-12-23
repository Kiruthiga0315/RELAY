# Phase 01A verification

Verified on 2026-12-22 IST in `the local RELAY checkout`. The Mac ran macOS 15.7.3 (24G419) on arm64 with Node 24.13.0, npm 11.6.2, Git 2.56.1, and 31 GiB available at preflight.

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

# Phase 01D verification

Verified on 23 December 2026 IST in `the local RELAY checkout` with macOS arm64, Node 24.13.0, npm 11.6.2 and Wrangler 4.177.0. Preflight found `main` at `d7f93271fbe76b1b833188b5fd4fc7e550e8266c`, the expected 13 modified and seven untracked Phase 01C files, and no remote. The 13 existing Vitest cases, build and actual Wrangler baseline passed. The owner approved the exact 20-file Phase 01C checkpoint. It was committed locally as `82a28c7e366ecefcfdb90d4d1c9c06404729362a`. Phase 01D changes remain unstaged.

The v2 specification and project references were reviewed. The Dellivery API PDF and relevant client brief and kickoff sections were checked locally. The PDF confirmed the origin, Bearer auth, 30/min/key, Retry-After, supported requests and IST date constraints. [Contract evidence](tms-contract.md#phase-01d-contract-evidence-and-validation) separates documented fields, historical evidence, application policy and unknown schemas. No live key validation or live TMS read, write, provisioning or webhook request was performed. No mock result is reported as live evidence.

## Commands

| Command or check | Exit | Observed result |
| --- | --- | --- |
| `npm run typecheck` | 0 | Strict browser, Worker, tooling and test configurations passed. |
| `npm run lint` | 0 | Zero warnings and errors. |
| `npm test` | 0 | 56 tests across three files: 13 existing and 43 new TMS tests. |
| `npm run build` | 0 | Production frontend built; asset names unchanged. |
| `npm run test:runtime` with approved loopback permissions | 0 | Four Wrangler 4.177.0 sessions started and shut down. Static site and health remained available. Unknown API, test and TMS proxy paths returned 404 in the normal Worker. |
| `git diff --check`, `git diff --cached --check`, `git check-ignore` and scoped static/privacy inspection | 0 for the overall check | No staged Phase 01D changes or dependency changes. Specification digest matched preflight; test secrets, runtime state and private data patterns were checked. |
| Live read-only or mutation checks | Not run | NOT EVALUATED. No real TMS requests. |

## Rate and migration evidence

The runtime harness materialized the exact v1 fixture and Worker from the approved checkpoint, seeded two tenants and 13 jobs, then restarted their same Worker storage with application schema v2 and the original Wrangler class migration. It verified tenant separation, credential-authenticated reads, schema version, cases, event counts, appointments, suppression, pending jobs and alarm state. Native alarms produced ten new effects, skipped cancelled and exhausted work, and preserved the unique prior effect. A forced DDL collision rolled back the attempted migration and preserved the existing version and reservations.

Fresh v2 fixtures exercised the server-only TMS client against injected synthetic fetch. On one key, **27 of 36** simultaneous reads were admitted and **nine** deferred; 27 calls matched 27 stored reservations. Another key remained independent: a synthetic 503 plus successful retry consumed two reservations, then a 429 consumed a third and established a 120-second shared cooldown. Concurrent requests during cooldown did not dispatch. A subsequent Wrangler restart preserved both reservation totals and that exact cooldown. SQLite with a deliberately injected deterministic clock accepted 30 reservations at one instant, declined the next at the 60-second boundary, then purged the expired rows and accepted one after 60,001 ms. This simulated boundary timing is distinct from the process restart.

Negative controls covered admission before dispatch, reservation of every attempt, pagination cycles, tampered or wrong-context encrypted keys, malformed PIN flags, DDL rollback and the absence of a mutation execution path. The pure mutation classifier treated synthetic loss and HTTP 5xx as uncertain without sending POST. The checks do not establish external provider idempotency or response compatibility.

## Scenario evidence

| Scenarios | Status | Evidence |
| --- | --- | --- |
| T01–T05 | PASS | Official origin accepted; unsafe origins rejected; URL encoding, Bearer header, and error/URL privacy asserted. |
| T06–T10 | PASS | Valid JSON and additive fields accepted; malformed/missing fields and remote redirects rejected; declared and streamed body size bounded. |
| T11–T13 | PASS | Attempt timeout, shorter operation deadline and caller AbortSignal propagation tested. |
| P01–P06 | PASS | Empty, single, exact-size and short pages followed; dedupe by NDR ID kept distinct same-AWB events. |
| P07–P12 | PASS | Repeated cursor, longer cycle and malformed continuation rejected; later-page failure and budget exhaustion returned incomplete results; AWB filter safely encoded. |
| R01–R06 | PASS | Pre-dispatch and retry admission asserted; concurrent same-key cap, virtual rolling-minute boundary, and different-key isolation verified. |
| R07–R12 | PASS | Capacity and cooldown survived runtime restart; expired records pruned with a virtual clock; safe retry times, invalid limits, and concurrent shared cooldown tested. |
| B01–B06 | PASS | Retry recovery, non-retryable auth/client errors, both Retry-After formats and invalid-header fallback tested. |
| B07–B11 | PASS | Very large delay defers, jitter and attempts bounded, and pure classification treats simulated mutation timeout and 5xx as uncertain. No mutation dispatcher exists. |
| V01–V08 | PASS | Valid slot/date, nonexistent/past/future/Sunday dates, invalid slot, IST midnight, month/year transitions tested. |
| V09–V14 | PASS | ASCII PIN, missing or contradictory flags, prepaid-only, empty opt-out, free-text RTO and strict address fields tested. |
| S01–S04 | PASS | Fresh and upgraded databases, rollback, suppression, appointment and job state verified. |
| S05–S08 | PASS | Missing, tampered and wrong-context credentials rejected before dispatch. No public proxy. |
| S09–S12 | PASS | No public mutation execution, no real TMS traffic, scoped marker scans passed, and Phase 01C runtime checks preserved. |

All Wrangler testing was local with a controlled temporary persistence directory. Synthetic responses came from the dedicated fixture's injected fetch. Scoped marker checks covered public HTTP responses, temp SQLite state and logs, built browser assets, Git eligibility, and absence of representative secret files. No paid infrastructure, customer outreach, publication or deployment occurred.

# Phase 01E verification

Verified on 23 December 2026 IST. The starting Phase 01D checkpoint was unstaged on `main` at `82a28c7e366ecefcfdb90d4d1c9c06404729362a`. The 56 existing Vitest cases, strict type checks, lint, build and local Wrangler harness passed before changes. The owner approved the exact 18-file Phase 01D checkpoint, committed locally as `89144f7b3f20847d8dd8c65a7dd401481d31e508`. Phase 01E changes are unstaged. The v2 specification digest remained unchanged. The official Dellivery PDF, client brief and kickoff constraints were checked locally. No provider endpoint was called.

| Command | Exit | Observed result |
| --- | --- | --- |
| `npm run typecheck` | 0 | Strict browser, Worker, tooling, and test checks passed. |
| `npm run lint` | 0 | Zero warnings or errors. |
| `npm test` | 0 | 76 cases across four Vitest files. All 56 previous cases still pass; the ambiguous HTTP 422 assertion now expects uncertain rather than definitive rejection. Twenty new policy, evidence, envelope and synthetic one-attempt transport cases passed. |
| `npm run build` | 0 | Existing frontend built; output asset names unchanged. |
| `git diff --check` and scoped Git/privacy checks | 0 | The specification and dependencies were unchanged, and no Phase 01E files were staged. |
| `npm run test:runtime` with approved loopback permissions | 0 | Six local Wrangler sessions exercised populated v1→v2→v3 state, command policy and alarms, clean restart and an actual controlled SIGKILL of a test process. All remaining sessions closed and scoped marker checks passed. |
| Live sandbox compatibility, actual provider idempotency retention and live mutation attribution | Not run | NOT EVALUATED. All provider behavior was synthetic. |

The earlier harness exposed two fixture defects: a migration rollback probe collided with the wrong test table after adding the NDR identity table, and the stale-lease probe depended on separate RPC calls staying within a short dispatch window. The collision is now deliberately created at a known DDL step, and the stale-lease probe observes and expires the lease inside one test RPC.

The scheduler uses the pre-existing SQLite alarm and per-key quota machinery. All writes in the harness use the fixed synthetic provider rather than network TMS access. The production Hono Worker has no outbound mutation transport. Test-only routes bind to the isolated fixture and its ephemeral authorization token. The synthetic provider's receipt model is deliberately labeled and must not be treated as a live contract. See the [command lifecycle and evidence rules](command-lifecycle.md).

## Phase 01E scenario traceability

The runtime harness checks A01–A13 across workflow edges, exact binding, expiry and supersession, foreign tenant/AWB, absent structured confirmation, fabricated references, unknown eligibility, duplicate admission and STOP without another confirmation. O01–O12 cover prepared and admitted supported operations, strict dates and dispatch-time eligibility, fresh exact-PIN evidence, documented prepaid mode, explicit refusal and suppression independent of shipment appointment.

J01–J12 cover atomic admitted state before dispatch, identity and ciphertext across restart, exact same-body/key replay, duplicate and conflicting-body controls, same bytes under a legitimately new authorization, envelope authentication, concurrent same-AWB exclusion and unrelated shipments proceeding. T01–T13 cover the internal-only dispatcher, path constraints, correct header/body, rate/cooldown, stale reservation, timeout, loss, 5xx and 4xx classification, 2xx awaiting independent evidence, and no automatic POST replay.

R01–R16 cover fresh GET, exact supported reattempt, wrong date/slot, pre-existing state, exact address, prepaid mode, recognized RTO and opt-out, unknown/read-failed/conflicting evidence, and verification or replay outcomes. Live field mappings remain NOT EVALUATED. S01–S11 cover suppression before admission and before/during/after dispatch, opt-out deduplication and shipment scope, takeover invalidation and reconciliation, and tenant isolation.

D01–D15 cover fresh schema, the actual v1→v2→v3 chain, stored quota/cooldown and shipment/job preservation, forced rollback, original identity and bytes across restart, duplicate alarm behavior, interrupted recovery before any replay, fencing, a cooldown alarm, and escalation on exhausted reconciliation. P01–P10 cover absent public routes, no journal plaintext credentials or exposed command/proposal payloads, scoped sentinel scans, no live TMS or customer outreach, and preserved Phase 01D regressions.

The synthetic provider has separate read and write behavior. It can commit, lose or delay responses, hide one GET result, return 5xx before or after effect, reject conflicting same-key bytes, and return malformed shipment observations. These cases establish local behavior under the modeled conditions, not actual provider semantics.


## Phase 01E interruption evidence

The final Wrangler run covered two distinct recovery cases.

- **Clean restart with a planted interrupted lease.** A synthetic write already had one effect. The fixture staged a `DISPATCHING` row and restarted with the same SQLite state. Recovery reconciled by GET, retained the authenticated envelope and key, and sent no additional POST.
- **Actual process interruption.** A separate synthetic POST persisted its effect and entered a response delay. The harness observed the durable dispatch state and one recorded provider call, then sent SIGKILL to its own detached test Wrangler process group. A new Wrangler session reopened the same SQLite directory and reconciled after the lease. It retained the original journal digest and provider key and observed one effect and one POST.

The first abrupt-stop run recovered correctly but the privacy scan found a literal synthetic sentinel in a generated test bundle left in Wrangler's temporary build directory by the kill. The harness now cleans that generated directory after the deliberate kill. It still scans captured output, runtime logs, SQLite state and browser assets. The final run exited zero. Real provider timeouts, receipt shape, visibility delay and key retention remain unverified.

## Phase 01E supplement verification

The [skill-assisted owner report](phase-01e-review.md) preserves E01–E40 and records the actual skill paths, adversarial findings, assumptions, limits, and corrections. The supplement followed the original implementation. Its negative tests were written before the targeted fixes.

| Command or check | Exit | Observed result |
| --- | --- | --- |
| `npm test -- tests/unit/command-policy.test.ts`, before targeted fixes | 1 | Reproduced missing negative evidence, keyed mismatch misclassification, pre-aborted provider invocation, reused event IDs, and non-null appointment classification in successive focused runs. |
| `npm run test:runtime`, before workflow fix | 1 | Reproduced a STOP-cancelled case left in COMMITTING. |
| `npm test -- tests/unit/command-policy.test.ts`, after fixes | 0 | 25 focused cases passed. |
| `npm run typecheck` | 0 | Strict checks passed. |
| `npm run lint` | 0 | Zero warnings and errors. |
| `npm test` | 0 | 81 passed across four files. Five tests added during the supplement; the previous suite remains. |
| `npm run build` | 0 | Production frontend built successfully. |
| `npm run test:runtime` with loopback approval | 0 | Six Wrangler sessions verified migrations, STOP after queued replay, delayed first-attempt reconciliation without a second ordinary POST, verified and cancelled workflow projection, same-key replay, and clean and abrupt recovery. All sessions shut down and scoped marker scans passed. |
| `git diff --check`, cached diff check, and scoped constraints/privacy checks | 0 | No test skips, added suppressions, dependency changes, private artifacts, staged changes or v2 content changes. |
| Critical decision-core branch coverage | NOT EVALUATED | Vitest provider unavailable in installed dependencies. Native Node experiment produced an empty source-file coverage table for the Vitest-transformed files. No dependency installed. |
| Live provider, frontend changes, release and Phase 01F | NOT EVALUATED | Outside the supplemental scope. |

Fresh-context Codex findings were independently checked against the working tree. The owner selected Codex-only review. Public Cloudflare references were read for SQLite transaction and alarm semantics.

## Phase 01F verification

The Phase 01E baseline produced 81 passing Vitest cases across four files. Typecheck, lint and build exited 0. The first synthetic Wrangler run exited 1 because the default sandbox blocked the loopback listener. The authorized loopback-only rerun of `npm run test:runtime` exited 0 and reproduced all six sessions. The Phase 01F runtime regression initially failed on the stale workflow projection version. The focused appointment test also failed before the guard change. The [Phase 01F review](phase-01f-review.md) records the exact live HTTP outcomes, replay comparison, acceptance matrices, and limits. Branch coverage remains **NOT EVALUATED**.

| Final command | Exit | Result |
| --- | --- | --- |
| `npm run typecheck` | 0 | Application, Worker and tooling TypeScript configurations passed. |
| `npm run lint` | 0 | ESLint passed with no warnings. |
| `npm test` | 0 | 84 tests passed across five files. |
| `npm run build` | 0 | Typecheck and Vite production build passed. |
| `npm run test:runtime` | 0 | Six Wrangler sessions plus the synthetic sandbox probe. Verified v1 through v4 migration paths, restart and SIGKILL recovery, workflow and rate-deferral behavior, immutable replay and duplicate refusal. |
| `git diff --check` | 0 | No whitespace errors. |

Scoped checks compared the actual live credential and application keys against Git-visible files, the tracked diff, browser assets, captured reports and the local durable state files. The full AWB was absent from the repository documentation and sanitized reports. The authoritative v2 digest matched its starting value. The source and tests use the existing installed dependency tree.

## Phase 01G verification and freeze

Phase 01F was committed at the owner-approved checkpoint `e7d9741ffb518bbbdc08711fb55d5e630d17d15c` from the exact 25-file audited snapshot. Phase 01G made no application or test changes. Baseline typecheck, lint, tests, build, synthetic runtime and diff check each exited 0. Vitest passed all 84 tests.

The Phase 01F ledger's migration wording covered historical v1 and v2 upgraded to the current schema. A separate Phase 01G local Workerd fixture adds direct populated v3→v4 evidence. It reopened seven synthetic command scenarios from the approved v3 schema and verified preserved ciphertext, decrypted request and key, immutable authorization version, projection cursor, pending job and alarm, opt-out intent and quota data. A forced failure at the schema version update rolled back the new column. All outbound requests were disabled in this fixture. The first two fixture attempts returned local errors, including a missing test-only alarm handler, before the successful attempt.

The normal runtime suite's marker scan covers its Wrangler state, captured logs and browser assets. The separate private probe's synthetic state is outside that automated scan. Phase 01G additionally checks actual known sensitive values against the sanitized source and evidence, excludes all private runtime state, and retains historical Phase 01F sanitized live evidence without repeating live calls.

Manifest, lockfile and installed direct versions match. Offline npm audit reported zero advisories from an empty offline cache, so current advisory coverage remains NOT EVALUATED. Branch coverage remains NOT EVALUATED. See [Phase 01G findings and A01–A40](phase-01g-review.md) and the [Day 02 handoff](day-02-handoff.md).

| Final Phase 01G command | Exit | Result |
| --- | --- | --- |
| `npm run typecheck` | 0 | All TypeScript configurations passed. |
| `npm run lint` | 0 | ESLint passed with zero warnings. |
| `npm test` | 0 | 84 tests across five files passed. |
| `npm run build` | 0 | Production build passed. |
| `npm run test:runtime` | 0 | Six local Wrangler sessions, SQLite persistence/migration/alarm recovery, SIGKILL recovery and synthetic private probe passed. |
| `git diff --check` | 0 | No whitespace errors. |

No application, test, dependency or authoritative specification changes occurred during Phase 01G. The final source and evidence bundle captures the actual working tree and excludes private runtime state, live markers and raw provider data. The final Day 01 documents are unstaged.

The existing npm dependency inventory also lists three extraneous entries (the @emnapi runtime, Sharp WASM package and tslib). This is retained in the audit evidence. Clean installation was not repeated during the freeze.

## Phase 02A verification

The approved publication commit on main passed the baseline six checks (the initial local runtime command encountered loopback sandbox EPERM and passed on retry with permitted synthetic loopback). Original Vitest expanded inventory contains 84 cases. The final suite passes all 102 cases across six files (18 additional cases, none missing). Final strict typecheck, ESLint, tests, Vite build, local runtime and diff check each exited 0. Existing runtime scenarios and the synthetic private probe pass. The populated v3→v4→v5 chain preserves encrypted command data, original authorization and projection fields, history and OBSERVED lock; injected v5 migration collision rolls back. The gated native fetch selection was exercised with interception of synthetic HTTPS requests, including internal operator resolution, stale/duplicate cases, authorization revocation, deadline boundary, preserved post-cutoff reconciliation, stale rate reservation and restart. Actual native sandbox and deployed connectivity remain NOT EVALUATED. No live operation occurred. The independent adversarial corrections and acceptance mapping are in [Phase 02A review](phase-02a-review.md).

## Phase 02B regression

All six baseline and final checks exited zero. Expanded test comparison retained 102 baseline cases and added 188 for 290 passing tests. The 11 synthetic Wrangler sessions and synthetic private probe passed before and after. The independent reviewer reproduced and retested privacy and semantic defects using synthetic fixtures. No hosted inference, deployed/native connectivity, private pilot accuracy, branch coverage or fluent-speaker review was measured. See [Phase 02B verification and metrics](phase-02b-review.md).

## Phase 02C verification

The [Phase 02C review](phase-02c-review.md) records the regression commands, baseline and final inventories, synthetic workflow and migration evidence, and evidence limits. Provider behavior in the added Wrangler cases is intercepted. The cases record authorized request counts and independent read-back separately from customer or carrier outcomes.

Phase 02C.1 preserves all 303 accepted tests and adds 33 consent tests. The 14-session Wrangler regression keeps the original 35 workflows and adds ten targeted consent cases and a durable restart check within the existing conversation sessions. Runtime assertions cover unrelated shipment confirmations, zero provider requests for consent, and committed consent evidence. The separate consent audit addendum preserves the original Phase 02C archive and records the final regression and independent review. No voice call, hosted inference, live TMS request or customer outreach was performed.

## Phase 02D evaluator verification

The [Phase 02D review](phase-02d-review.md) and separate audit archive record exact-JSON HTTP tests against synthetic provider fixtures, accepted baseline preservation, migration and restart evidence and independent adversarial retests. Captured response timings are localhost synthetic observations. Organizer compatibility, live provider behavior and production logging remain unevaluated.
