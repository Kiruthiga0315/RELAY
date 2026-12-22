# Phase 01G independent foundation audit and Day 01 freeze

**Recommendation** · CONDITIONALLY READY for Day 02 after owner approval. The foundation audit found no confirmed P0 or P1 Day 01 blocker. The normal Worker remains fail-closed for live writes. The remaining P2 and P3 findings define the next integration and release work.

## Provenance and scope

The audit started on main at `7dcdb349f229275b3f34954becb212fcf80eb4e4` (Phase 01E) with exactly 20 modified and five new Phase 01F files. The owner approved only those 25 files for the Phase 01F checkpoint. Each file matched the audit-start snapshot, passed privacy and staged-diff checks, and was committed as `e7d9741ffb518bbbdc08711fb55d5e630d17d15c`. The Phase 01G documents remain unstaged. Application source and tests are unchanged from the approved Phase 01F checkpoint, and no dependencies were changed.

The authoritative v2 SHA-256 is `6a8e57bdec38b6287788b12dbb212c2de7950f5d895dd12a37a7fda025d4f2fd`. The full specification was read during Phase 01F and its unchanged text and relevant requirements were consulted for this review. The official TMS PDF and registered dashboard requirements previously inspected locally were compared with the current implementation and traceability records. No live TMS call, provisioning, mutation, replay, external review, deployment, publication or paid activity took place during Phase 01G.

## Architecture audit

| Requirement | Classification | Actual implementation and limit |
| --- | --- | --- |
| Single TypeScript repository | IMPLEMENTED | Strict browser, Worker and tooling configuration. |
| React and Vite frontend | IMPLEMENTED | Static landing foundation; feature views are planned for later phases. |
| Hono Worker boundary | IMPLEMENTED | Normal health route and static assets only. |
| SQLite persistence | IMPLEMENTED | Per-tenant class, schema v4, transactional migration and restart evidence. |
| Tenant identity and encrypted credentials | IMPLEMENTED | Purpose-tagged HMAC, AES-GCM with random 96-bit nonce, separate keys and tenant-bound AAD. |
| Durable scheduling | IMPLEMENTED | Synthetic job dedupe, bounded alarms and leases. Command alarm depends on authorized configured transport. |
| Typed TMS client | IMPLEMENTED | Fixed-origin requests, typed responses, pagination and independent evidence. |
| Durable per-key rate limiting | IMPLEMENTED | 27 reservations/minute default, 30 maximum, persisted cooldown and capped GET attempts. |
| Deterministic mutation authorization | IMPLEMENTED | Scoped proposals, exact confirmation, final eligibility/consent and ownership fences. |
| Durable journal and immutable request | IMPLEMENTED | Atomic command admission, uniqueness, encrypted bytes and stable key. |
| Independent reconciliation | IMPLEMENTED | Conservative OBSERVED, VERIFIED and uncertain dispositions; actual reattempt observation preserved. |
| Consent/workflow separation and human takeover | IMPLEMENTED | Versioned projection cursor, shipment-wide suppression and takeover fencing. |
| Direct native live mutation transport | PLANNED | Normal Worker has no live mutation capability; the private local bridge demonstrated only scoped Phase 01F operations. |
| Provider contract for other writes | PARTIAL | Synthetic policy and builders exist; actual address, payment, RTO and opt-out write semantics remain unverified. |
| Hosted AI and external services | PLANNED | No unauthorized external service dependency in the foundation. AI and orchestration remain future integration. |

## Independent findings

Three fresh-context Codex reviewers inspected actual source and tests in read-only mode. They covered authorization/projection, persistence/recovery, independently scoped bridge egress, credential routing, dependencies and reproducibility. The findings below are reasoned from the identified code paths. No live experiment was repeated and no reviewers modified files.

| ID / severity | Source and triggering condition | Expected and actual behavior | Evidence, consequence and disposition |
| --- | --- | --- | --- |
| G-AUD-01 / P2 | [journal.ts](../worker/commands/journal.ts):448,490,539,582,617. Operation begins just before seven minutes from admission. | The durable recovery cutoff should bound scheduling. Current step checks age on entry and clamps scheduling, while an already-started GET or synthetic opt-out can complete beyond the cutoff within its own bounded budget. | No unbounded retries or extra live reattempt demonstrated. Phase 01F reattempt also requires five-minute evidence. Treat the seven minutes as a start/scheduling cutoff; specify and test strict late-completion behavior before wider native transport. Deferred. |
| G-AUD-02 / P2 | [sandbox-probe.ts](../scripts/sandbox-probe.ts):24–43. Local approval label matches a replaced tenant credential's label. | Grant should be independently bound to its approved derived tenant identity and mode. Current private runner derives identity from current credential and compares a mutable label. | Source review; no actual credential substitution observed. Local inputs are owner-controlled, normal Worker cannot load this grant. Bind stable tenant identity and explicit mode before additional probe use. Deferred. |
| G-AUD-03 / P2 | [journal.ts](../worker/commands/journal.ts):371,558, [sandbox-worker.ts](../tests/runtime/sandbox-worker.ts):39–46, [sandbox-probe.ts](../scripts/sandbox-probe.ts):89–125. Local bridge transport adds delay. | A durable rate reservation should remain fresh at egress; both reads and writes should retain caller deadlines. Journal checks 250 ms freshness before dispatch; the probe uses a separate 1.5-second POST deadline, and bridge GETs receive a new timeout. | No additional historical POST or actual rate violation established. Local queued bridge work could exceed the intended latest-send window. Carry trusted reservation-based latest-start metadata plus the original read deadline before evolving live transport. Deferred. |
| G-AUD-04 / P2 | [sandbox-probe.ts](../scripts/sandbox-probe.ts):103–122, [journal.ts](../worker/commands/journal.ts):335. Intent marker created but egress deadline expires before provider fetch; independent later observation happens to match. | Replay should require positive initial egress evidence as well as immutable original bytes and key. Existing exclusive marker establishes consumption intent before final egress. | Actual Phase 01F first POST has separately recorded HTTP 200 and independent GETs; no evidence of this scenario in that run. Preserve exclusive intent marker and require positively established first dispatch before future discretionary replay. Deferred. |
| G-AUD-05 / P2 | [sandbox-worker.ts](../tests/runtime/sandbox-worker.ts):137–140, [coordinator.ts](../worker/tenant/coordinator.ts):142–171. Discovery reads unfiltered NDR pages. | A dedicated shipment probe should default to the exact AWB. Current explicit pagination discovery persisted NDR IDs, AWBs and reasons for rows returned under the dedicated tenant. | Phase 01F recorded two 50-row pages. Extra row provenance remains unknown; raw records are excluded from evidence. Make optional pagination transient and explicitly scoped before another probe. Deferred. |
| G-AUD-06 / P2 | [schema.ts](../worker/tenant/schema.ts):119–126, [runtime/run.ts](../tests/runtime/run.ts):184,198–199,264–279. Existing harness upgrades v2 directly to v4 and inserts commands later. | Verify populated v3 command migration and rollback. The checked-in suite did not directly exercise the populated transition. | Supplementary Workerd test now reopens exact historical v3 SQL storage using current v4 with seven populated command scenarios, encrypted data, jobs, opt-out intent, quota and alarm. A forced schema-version update failure rolls back the new column. Passed. Persistent harness expansion deferred; documentation qualified. |
| G-AUD-07 / P2 | [schema.ts](../worker/tenant/schema.ts):116, [journal.ts](../worker/commands/journal.ts):387, [command lifecycle](command-lifecycle.md). OBSERVED or NEEDS_HUMAN command remains locked. | A later legitimate operation needs a reviewed resolution and audited lock release. Existing unique ordinary-AWB index retains the lock for unattributed and escalated effects. | Intentional fail-closed behavior. Phase 01F OBSERVED is valid. Day 02 must define human resolution and re-admission semantics without inventing attribution, resetting state or creating an uncontrolled retry. Deferred orchestration requirement. |
| G-AUD-08 / P3 | [sandbox-probe.ts](../scripts/sandbox-probe.ts):11–15,19–23,56. Existing local input/state path has links or unexpected permissions. | Private path ownership and state confinement should be checked. Current runner resolves parent and checks input file mode, but existing state child is not independently validated and input open follows a separate stat. | No actual historical escape or leak asserted. Harden private state path ownership and no-follow opens before future probe reuse. Deferred. |
| G-AUD-09 / P3 | [runtime/run.ts](../tests/runtime/run.ts):318–327, [sandbox-test.ts](../tests/runtime/sandbox-test.ts):10–20. Generic marker scan follows existing Wrangler trees. | Test-only probe state and generated keys also deserve a dedicated scan. Current synthetic runtime marker scan does not include that separate tree/its keys. | Current audit separately checks Git-visible files, build artifacts and known Phase 01F sensitive values; automated coverage is narrower. Document scope and add dedicated synthetic scan later. Deferred. |
| G-AUD-10 / P3 | [sandbox-probe.ts](../scripts/sandbox-probe.ts):4–5,124–129. Uses transitive esbuild/Miniflare and traces response-conversion failures. | Dependency assumptions and trace accounting should be explicit. The pinned npm tree resolves these packages, but neither is a direct dev dependency; conversion failure could append a second trace entry for one call. | Manifest and current installed versions agree; no actual replay trace ambiguity. Qualify tool coupling and consider direct declarations at authorized dependency maintenance; retain one trace entry per egress in future. Deferred. |
| G-AUD-11 / P3 | [runtime/fixture.ts](../tests/runtime/fixture.ts):165–189, [tms.test.ts](../tests/unit/tms.test.ts):181–207. Local cooldown and read-transport failure tests exercise different layers. | End-to-end journal 429/mixed failure handling needs a dedicated alarm scenario for branch-level claims. | Existing local cooldown and transport regressions pass; provider rate-limited journal branch coverage is unmeasured. Keep evidence scoped; defer extra coverage. |
| G-AUD-12 / P3 | [runtime/run.ts](../tests/runtime/run.ts):59–74,184–199, [README](../README.md). Harness reads ancestors via Git and uses POSIX process groups. | Clean checkout must retain required Git objects and appropriate OS/runtime. Source-only archive cannot supply historical Git objects. | Local repository has both exact required ancestors. Full-history clone must retain them; no remote exists currently. Preserve historical fixture sources for inspection, document POSIX prerequisites and check clean install/clone before release. Deferred. |

There were no confirmed P0 or P1 application defects. No application correction or broader refactor was warranted. P2/P3 items were recorded rather than changing behavior beyond the authorized freeze. The populated migration verification was an audit-only local test.

## Threat model and security review

| Boundary / asset | Verified controls and residual risk |
| --- | --- |
| Public Worker / browser | The default entry point binds only normal Hono and tenant components. Health/static and unknown/diagnostic request tests pass. No evaluator or arbitrary mutation proxy. The browser build has no private probe entry point. |
| Credential / tenant storage | Independent keys, purpose-bound AAD, random nonce, encryption of credentials and commands, identity validation against decrypted key. Synthetic negative controls and cross-tenant tests pass. RPC callers remain a trusted boundary requiring future scoped evaluator handles. |
| Command journal / persisted content | Parameterized SQL, unique logical/proposal and unresolved AWB keys, synchronous local admission/dispatch intent, immutable bytes and key, lease fences. Evidence predicates distinguish observation from attribution. |
| STOP and takeover | Existing alarm/command race tests preserve suppression, prevent ordinary pre-dispatch effects and keep previously sent work reconcilable. A stale cursor cannot project onto newer human-owned workflow. |
| External provider | Fixed HTTPS origin, manual redirects, bounded response/read size and budget, durable quota. Provider key retention and native deployed Worker connectivity remain unknown. |
| Private probe | Separate test entry, loopback binding, ephemeral session credential, fixed routes and body, digest validation, exclusive markers and durable one-time replay event. Residual local-grant/egress issues listed above; scope remains closed after Phase 01F. |
| Logs, archive and private state | Scoped privacy inspection excludes live runtime state, private source materials, raw provider responses and actual attempt markers. Phase 01F historical evidence uses sanitized fields. No customer records or key values are included. |

## Dependency and reproducibility audit

Node v24.13.0, npm 11.6.2 and Wrangler 4.177.0 match the project engines and pinned lockfile. The 18 direct package versions match their installed manifests and the lockfile. The four runtime dependencies (Hono, React, React DOM and Zod) are MIT-licensed and serve existing code. The installed development dependency tree includes permissive packages plus LGPL, MPL and CC-BY entries among Sharp/libvips, LightningCSS and caniuse-lite; retain applicable notices and review distribution obligations before publication. No dependency upgrade or new package was introduced. The existing npm tree reports three extraneous entries, @emnapi/runtime 1.11.3, @img/sharp-wasm32 0.35.5 and tslib 2.9.1. These are recorded as a P3 clean-install reproducibility finding within G-AUD-12. No tree cleanup or installation was performed.

The installed transitive esbuild 0.28.2 and Miniflare 5.20261217.1 support the private probe. `npm ls --all --json` exited 0. `npm audit --offline --json` exited 0 and printed zero advisories, but its fresh offline cache cannot establish current advisory coverage. Current vulnerability database evaluation remains NOT EVALUATED. License metadata was inspected; release-wide license compliance and a clean offline reinstall were not established.

The standard historical harness requires commits `82a28c7e366ecefcfdb90d4d1c9c06404729362a` and `89144f7b3f20847d8dd8c65a7dd401481d31e508`, with Git object access. The supplementary audit uses `7dcdb349f229275b3f34954becb212fcf80eb4e4` for v3. A future public full-history clone can contain these objects if the owner publishes the full ancestry. Source-only archives and a shallow clone lacking them cannot run the unchanged historical harness. The private audit includes extracted fixture sources for review but excludes Git internals.

## Provider evidence and Day 02 readiness

The official sandbox PDF documents Bearer authentication, 30 requests/minute/key, Retry-After, pagination termination, supported endpoints, reattempt fields/slots and idempotency header. Phase 01F observed NDR, REATTEMPT_SCHEDULED, uppercase COD, opted_out false, null then exact next_attempt, and event/at timeline entries without documented stable IDs or keys. The normalized synthetic response-shape test preserves OBSERVED for unattributed intended-state evidence.

The Phase 01F first reattempt and replay each returned HTTP 200 (66 ms and 38 ms respectively). Independent read-back showed the appointment changed to the approved date/slot, timeline count increased from one to two, then the replay preserved the exact appointment, status, opt-out and timeline. No additional observable replay effect occurred. These are historical Phase 01F results, independently checked against retained sanitized reports. No claim is made about universal replay guarantees, native transport, delivery rescue or other live writes.

**Conditionally ready** for approved Day 02. Resolve native transport safely before enabling normal live dispatch; validate uppercase COD/payment semantics; define audited human resolution of OBSERVED/unresolved commands; clarify evaluator response under uncertainty; verify address/PIN, payment, RTO and opt-out contract under applicable separate approvals. See [handoff](day-02-handoff.md). No orchestrator, evaluator or AI functionality was created.

## Day 01 acceptance matrix

| Criterion | Result | Evidence |
| --- | --- | --- |
| A01 · Authoritative v2 digest | PASS | Byte-for-byte digest matched. |
| A02 · Repository state | PASS | Initial 25-file snapshot and approved checkpoint verified. |
| A03 · Strict TypeScript | PASS | Baseline and final command evidence. |
| A04 · Lint | PASS | Baseline and final command evidence. |
| A05 · Build | PASS | Vite and typecheck. |
| A06 · Existing tests preserved | PASS | All 84 Vitest tests and runtime scenarios. |
| A07 · Actual local Worker | PASS | Native local Wrangler runtime. |
| A08 · Durable Object persistence | PASS | Clean and abrupt restart scenarios. |
| A09 · Migration | PASS | Historical v1→v2→v4 suite and targeted populated v3→v4 with rollback. |
| A10 · Tenant identity/isolation | PASS | Actual local synthetic credential and tenant checks. |
| A11 · Encrypted credential | PASS | Authenticated encrypted storage, negative controls and scoped scan. |
| A12 · Job/alarm recovery | PASS | Durable jobs and interruption scenarios. |
| A13 · Typed TMS contract | PASS | Request/response schemas and client tests. |
| A14 · Pagination | PASS | Synthetic page/cursor tests. |
| A15 · Durable limiter | PASS | SQLite shared reservations and cooldown tests. |
| A16 · Bounded read retries | PASS | Transport attempt, timeout and cooldown tests. |
| A17 · Scoped proposal/confirmation | PASS | Foreign/stale, exact binding cases. |
| A18 · Durable command admission | PASS | Zero attempts before durable admission and uniqueness. |
| A19 · Logical operation identity | PASS | Duplicate confirmation and restart cases. |
| A20 · Original request and key | PASS | Encrypted exact values, recovery and replay comparisons. |
| A21 · STOP/takeover | PASS | Existing local command race tests. |
| A22 · Workflow version fencing | PASS | Stale committing revision rejected; migration cursor preserved. |
| A23 · Existing appointment | PASS | Null-only reattempt eligibility and unknown/matching/different negatives. |
| A24 · Uncertain recovery | PASS | Bounded read-only recovery and no blind POST; G-AUD-01 documents cutoff nuance. |
| A25 · Automatic live replay disabled | PASS | Normal Worker no mutation capability; synthetic explicit replay and separate private claim. |
| A26 · Public arbitrary proxy absent | PASS | Worker entry and negative route checks. |
| A27 · Authenticated real read evidence | PASS | Historical Phase 01F sanitized trace. |
| A28 · Real reattempt evidence | PASS | Historical Phase 01F HTTP 200 and approved scope. |
| A29 · Independent intended-state observation | PASS | Historical Phase 01F exact appointment and status. |
| A30 · Same-key replay evidence | PASS | Historical Phase 01F exact key/body fingerprint equality. |
| A31 · No additional observed replay effect | PASS | Historical Phase 01F unchanged appointment and timeline. |
| A32 · OBSERVED vs VERIFIED | PASS | Actual Phase 01F OBSERVED; synthetic predicate tests. |
| A33 · Provider unknowns | PASS | Contract classification and handoff. |
| A34 · Private bridge | PARTIAL | Fixed route, loopback, authentication, one-time marker/replay checks verified; local tenant-grant and egress limitations remain P2. |
| A35 · Native transport limitation | PASS | Direct local Worker timeout root cause remains unknown; test bridge evidence is separately identified. |
| A36 · Scoped data protection | PASS | Git-visible/archive source and sensitive marker checks; residual scope limitations documented. |
| A37 · No unauthorized external activity | PASS | Phase 01G used synthetic/local tests, no live TMS calls or other external operations. |
| A38 · No unresolved P0/P1 | PASS | Independent source review and supplemental verification. |
| A39 · Day 02 documentation | PASS | [Handoff](day-02-handoff.md) complete. |
| A40 · Day 02 unstarted | PASS | No implementation beyond audit documents. |

## Skill use

All selected instructions are installed under `~/.codex/skills/`. The previously read unchanged skill instructions were reused where applicable; new audit-specific instructions were read for this phase. No scripts from downloaded skill folders were executed.

| Actual source path | Contribution and evidence |
| --- | --- |
| `~/.codex/skills/using-agent-skills/SKILL.md` | Skill selection restricted to the authorized audit. |
| `~/.codex/skills/constraint-driven-development/SKILL.md` | Preserved 84 tests, strict checks, approval boundaries and zero-cost scope. |
| `~/.codex/skills/architecture-review/SKILL.md` | Classified the v2 foundation and identified native integration dependencies. |
| `~/.codex/skills/doubt-driven-development/SKILL.md` | Three independent read-only Codex reviews; findings reconciled against actual source. |
| `~/.codex/skills/threat-modeling/SKILL.md` | Reviewed trust boundaries for tenant, journal, private bridge and public Worker. |
| `~/.codex/skills/security-and-hardening/SKILL.md` | Scoped credential, privacy, local grants and artifact checks. |
| `~/.codex/skills/code-review-and-quality/SKILL.md` | Reviewed implementation, tests and evidence, prioritized P2/P3 deferral. |
| `~/.codex/skills/dependency-risk-audit/SKILL.md` | Compared manifest, lock, installed versions and license metadata; recorded incomplete advisory coverage. |
| `~/.codex/skills/documentation-and-adrs/SKILL.md` | Preserved previous history and added handoff, proposed policy and evidence corrections. |
| `~/.codex/skills/verification-before-completion/SKILL.md` | Captured command outputs, supplementary migration and archive-integrity evidence. |

Systematic debugging and TDD were reserved for confirmed blocking application defects. No such defect required a source correction. The first supplementary fixture failed locally because its test-only Durable Object lacked an alarm handler; fixing that fixture allowed actual migration/rollback evidence. No production code was changed.

Owner decisions remain final freeze approval, the [proposed agent policy](proposed-agent-policy.md), future authorized Day 02 work, and technical dependencies in the handoff. Phase 01G does not certify production readiness. Branch coverage remains NOT EVALUATED.
