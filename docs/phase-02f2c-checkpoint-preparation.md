# RELAY — Phase 02F.2c exact historical checkpoint preparation

**Publication readiness verdict — READY FOR OWNER REVIEW AND SEPARATE LOCAL CHECKPOINT AUTHORIZATION.**

The exact 11-file accepted synthetic write-back implementation was reconstructed on the restored Phase 02F.2b + 02F.2d prerequisite. All six regression commands passed. All 363 accepted unit-test identities, 69 read-only runner cases, 38 activation cases and 57 synthetic accounting traces were preserved. This report grants no commit or live execution authorization.

## 1. Authoritative baseline and evidence

| Property | Verified result |
| --- | --- |
| Branch | `main` |
| Current HEAD and candidate parent | `0fa54acac894cd5a4f7c6677999a0d0f0d938791` |
| Parent of prerequisite checkpoint | `c48f2d26e517e0f13d1dfc4ccf3e53721e19a1a0` |
| Existing local origin/main | `a29cb7ac2c6d17dbf4402d6d9c85f3c35d7a982d` |
| Ahead of existing origin/main | 8 commits |
| Primary index SHA-256 | `9fd788360e4e5794b2f39f6b39590b67395f3548b3725c074ad430d161093363` |
| Primary dirty inventory before preparation report | 6 modified, 10 untracked |
| Candidate inventory | 6 modified, 5 added, 0 deleted |
| Application schema | v6 |
| Evaluator default | Disabled |

The authoritative v2 specification matched SHA-256 `6a8e57bdec38b6287788b12dbb212c2de7950f5d895dd12a37a7fda025d4f2fd`. The specification, implementation review, feasibility assessment, security review, prerequisite audit and B+D preparation report were inspected. All 17 prerequisite commit file hashes matched their earlier accepted revisions.

| Preserved audit archive | Verified SHA-256 |
| --- | --- |
| RELAY_Phase02F2B_PreExecution_Audit.zip | `ec694e0d7338115527aecc2a495fb7b38dab94ff97f8cd323df8a9056b64d176` |
| RELAY_Phase02F2B_Audit.zip | `4cd8f93cd8cbdfef9109da77bae3921e045cd053a05049b0f2ba7cbf10bd3d15` |
| RELAY_Phase02F2D_Audit.zip | `49b9dec0340115361077d386e12246cda5b3faf0599f3e073eb7d021de2aae9a` |
| RELAY_Phase02F2E_Audit.zip | `f8fd18f01831fdf657bcf30cf8a4a50f7dc697f0fb6ebbb40e9eabe057d2a240` |
| RELAY_Phase02F2C_Final_Audit.zip | `5db0c026be70eadb90f8e67507fc9146cfd54ebbf7c219d30ec61bf1865f016e` |

The accepted C archive contains ten sanitized evidence entries, including the changed-file inventory and source SHA-256 manifest. ZIP integrity and all nine internal manifest digests matched. The archive records source hashes rather than individual source payloads. Each current file matched its archive-recorded digest and the retained original final-audit scratch source byte for byte. All candidate hashes were verified again after the full regression.

## 2. Exact candidate and provenance

Git archive exported the 115-file committed prerequisite into a disposable checkout. A separate copy of the local Git metadata provided the genuine historical objects for migration tests. The eleven verified C files were overlaid, yielding 120 Git-visible candidate files. All 109 non-overlaid parent files match the prerequisite. The existing pinned installed dependencies were copied without installation.

| Change | Exact path and accepted historical purpose | Accepted and reconstructed SHA-256 | Comparison |
| --- | --- | --- | --- |
| Added | `docs/phase-02f2c-implementation-review.md` — accepted implementation and limitations | `c6d28aad3fa18a17933b81a96867aa1668efb3a41b96469558c4eb151bf49fc5` | Exact |
| Modified | `tests/runtime/run.ts` — B+D dispatcher with added C synthetic suite | `6dbbc3123a8e263929b4a512fca1342cfae6ac214b1bd7f5c3c5967acd64d95c` | Exact |
| Added | `tests/runtime/synthetic-write-worker.ts` — fixture-only guard and intercepted transport | `36d070e02d20a73e0e809600ca7f5921f200196f15522ed52481b65bfa2bd9ac` | Exact |
| Added | `tests/runtime/synthetic-write.ts` — S01–S13 integration assertions | `0638097e823236824afcdb5f2c37f5178137f171976c734330b73bba78bec909` | Exact |
| Modified | `tsconfig.tools.json` — B configuration with synthetic Worker excluded from tools | `943aeaceab1e80ba26624f69cb499aa02eb601cf5241c442752a83983cf6925d` | Exact |
| Modified | `tsconfig.worker.json` — B configuration with synthetic Worker included | `dbb4482c9845090268fc387ffaaaf4179d2ed46d71665286a9280fd2e780718d` | Exact |
| Modified | `worker/commands/journal.ts` — exact confirmation, scoped dispatch and fenced recovery | `01f54e0de3ea096c26cfc39f92837ceabed1a804a0b90f651f11eeda16a8f0a6` | Exact |
| Added | `worker/commands/synthetic-write-grant.ts` — strict synthetic grant and immutable body | `1be8345ad1b8d0f38963c45f6c819478a82a77a0a9da74e58eb1d96e6e54478f` | Exact |
| Added | `worker/commands/synthetic-write.ts` — durable stage and egress enforcement | `55f0a293a679276a78a9f689ae6bb3cbca3ded26e24c1f41bc87d9eb0da67834` | Exact |
| Modified | `worker/tenant/coordinator.ts` — authenticated flow, admission and alarms | `9df9baed1d2840868a75443e6d2669c644ec9e57a77aaaf56367b5a341230732` | Exact |
| Modified | `worker/tms/transport.ts` — exports existing bounded JSON and abort helpers | `548f3798d1b64008598d5647ecde8c885ffe87ca079fe848d4b84901a6350c80` | Exact |

The complete candidate delta contains 1,239 insertions and 21 deletions. The parent-to-candidate patch is 1,580 lines and passed a read-only Git apply check against the copied prerequisite index, including the five new files.

- Disposable candidate — `<audit-scratch>/candidate`
- Verified patch — `<audit-scratch>/phase-02f2c-candidate.patch`
- Patch SHA-256 — `296bc7f59f709cbc415bb26beb53a7004b90ebb396cd733ee6467927897bbf70`

The preparation report is separate from the approved 11-file implementation closure.

## 3. Fresh regression results

Node 24.13.0 and npm 11.6.2 ran the project's pinned TypeScript 6.0.3, Vitest 5.1.2 and Wrangler 4.177.0 stack. All commands ran sequentially on the disposable candidate under a macOS process sandbox denying external networking and permitting local loopback. Writes were confined to scratch except for the existing inactive temporary Wrangler registry entry used by the historical launcher that strips environment variables. The registry entry was restored and its original bytes verified. No dependency installation or application changes were necessary.

| Command | Exit | Fresh result |
| --- | ---: | --- |
| `npm run typecheck` | 0 | Application, Worker and tools projects passed |
| `npm run lint` | 0 | Zero warnings or errors |
| `npm test` | 0 | 363/363 passed, 11 test files. Default and JSON reporters enabled for the same run. |
| `npm run build` | 0 | TypeScript and Vite build passed |
| `npm run test:runtime` | 0 | Complete local regression, historical migrations, rollback, read-only runner, activation and synthetic write-back passed |
| `git diff --check` | 0 | Tracked diff clean. All five new files separately checked with no-index whitespace checks. |

The 363 unit identities matched the final C archive and the prerequisite B+D accepted identity multiset. One archived redacted test title had its original name digest verified without revealing the removed dummy userinfo. The 69 native read-only runner and 38 activation records matched their accepted identities, decisions and accounting exactly. Historical populated migrations v3→v4, v4→v5 and v5→v6, rollback and interruption/restart assertions passed. All Wrangler sessions shut down and the runtime credential-marker scan passed. Optional browser screenshot capture remains supported by historical evidence and was outside this standard command invocation.

## 4. S01–S13 acceptance and request accounting

| Group | Traces | Maximum starts | Maximum intercepted POSTs | Tested behavior | Fresh result |
| --- | ---: | ---: | ---: | --- | --- |
| S01 | 1 | 6 | 1 | Authenticated confirmation, pending, independent read-back, OBSERVED and retained lock | PASS |
| S02 | 2 | 0 | 0 | Grant, tenant, credential, audience, payload and expiry binding | PASS |
| S03 | 4 | 6 | 1 | Immutable command, exact proposal, duplicate confirmation | PASS |
| S04 | 11 | 5 | 1 | Alternate method, URL, shipment, query, header and redirects | PASS |
| S05 | 11 | 4 | 0 | Admission and preflight gates, NDR identity, duplicates and pagination | PASS |
| S06 | 2 | 8 | 1 | Concurrent eighth-slot and ninth-start rejection, restart | PASS |
| S07 | 1 | 6 | 1 | Timeout-after-effect, second POST denial and independent read-back | PASS |
| S08 | 2 | 8 | 1 | Delayed visibility, read-back exhaustion | PASS |
| S09 | 4 | 7 | 1 | Rate cooldown, transport loss, stale reservation | PASS |
| S10 | 5 | 8 | 1 | Charge and sync failure, interrupted invocation, rollback and restart | PASS |
| S11 | 9 | 8 | 1 | Expiry, stale lease, STOP and takeover races | PASS |
| S12 | 3 | 7 | 1 | Conflicting evidence, unknown timeline attribution and late responses | PASS |
| S13 | 2 | 6 | 1 | Isolation, legacy replay denial, authenticated customer and privacy | PASS |

**57/57 trace records matched the archived accounting exactly as a multiset within their own scenario group**, including multiplicity, charged starts, invocations, intercepted calls, POSTs, stage sequence and terminal decision. S05, S10 and S11 contain parallel subcases that append results on completion. Their ordering differed from the archive; their full accounting records and multiplicities matched. The other ten groups matched in order as well.

Every trace stayed within eight durable starts, one POST, and three read-back starts. The fixture's deny-all outbound service recorded zero escaped calls. The happy path consumes four pre-write GETs, one intercepted POST and one independent GET. Two further read-back slots are available within the reconciliation scope. The permanently consumed POST slot survived a charged-before-invocation restart with zero intercepted POSTs on that path. No retry or evidence probe bypassed the scoped limits.

## 5. Independent inspection and privacy findings

- **Isolation.** The normal Worker entry point exports the ordinary coordinator. Only the test Worker constructs the synthetic guard. A freshly generated production Worker bundle excluded the synthetic grant purpose, guard tables and fixture control bindings. The fixture supplies the intercept and rejects generic network access. The accepted read-only runner, manifest, ledger, Worker and evidence projection remain byte-identical to the prerequisite. The production entry point, schema, Wrangler configuration and dependency manifests are unchanged.
- **Authorization.** The strict schema fixes tenant, runtime audience, credential fingerprint, synthetic AWB, origin, date, slot, immutable body digest and byte length, command and idempotency identities, expiry and cap. The guard checks the exact method, URL, headers and body, with manual redirects. Raw proposals, raw confirmation, generic provider calls and legacy replay cannot substitute for the scoped authenticated customer workflow.
- **Durability.** Confirmation is bound to the proposal and journal command. The unique stage index and SQL ordinal constraint enforce the single POST charge and eight-start maximum. Dispatch intent and the charge share a transaction, storage sync precedes the last egress gate, and active fence, authorization, rate reservation, expiry, STOP and takeover are rechecked before invocation. Restart uses the existing ledger. Completion records and read-back transitions share a fenced transaction. Fresh fault, concurrency and rollback tests passed.
- **Outcome integrity.** Matching independent shipment evidence produces OBSERVED and retains the shipment lock. A write response remains pending until read-back; ambiguous evidence preserves uncertainty or calls for human review. The guarded baseline omits timeline attribution and the bounded reconciliation path cannot promote a matching state to VERIFIED. The provider's timeline vocabulary remains undocumented and historical N30 remains PARTIAL.
- **Privacy.** Scanned 120 candidate regular files and 1,456,433 bytes for private keys, token shapes, credential URLs, literal bearer capabilities, session cookies and JWT-shaped values, and filenames for private artifacts. Two pattern hits were deliberate synthetic negative controls in unchanged tests and the accepted read-only fixture. Confirmed findings were zero. No new skip or checker suppression was detected. The synthetic fixture assertions withhold credential, identifiers, authorization and idempotency values and arbitrary provider fields. Private live evidence and credentials were excluded from the scan.

No new security-relevant design or implementation was made. The original independent source audit and final acceptance remain the implementation authority. This reconstruction establishes synthetic checkpoint reproducibility. Actual provider write acceptance, receipt semantics, freshness, idempotency retention, physical storage failures and arbitrary identical-credential storage rollback remain outside its scope. No remote dependency advisory scan, live provider tests, hosted model evaluation or deployment was undertaken.

## 6. Git, migration ancestry and preserved remaining work

All four mandatory migration ancestors remain reachable, together with both additional historical fixture roots.

| Historical root | Verification |
| --- | --- |
| `82a28c7e366ecefcfdb90d4d1c9c06404729362a` | Reachable |
| `89144f7b3f20847d8dd8c65a7dd401481d31e508` | Reachable |
| `7dcdb349f229275b3f34954becb212fcf80eb4e4` | Reachable |
| `e7d9741ffb518bbbdc08711fb55d5e630d17d15c` | Reachable |
| `a29cb7ac2c6d17dbf4402d6d9c85f3c35d7a982d` | Reachable |
| `65f8b6ccb0955e28dbb53e8964c7235de58554cd` | Reachable |

The original 125 Git-visible file hashes, branch references and primary Git index bytes were checked unchanged after the regressions. All sixteen initial dirty paths were preserved. Eleven belong to the proposed checkpoint and the other five are pre-existing untracked evidence documents:

```text
docs/phase-02f2c-feasibility.md
docs/phase-02f2c-prerequisite-audit.md
docs/phase-02f2c-security-review.md
docs/phase-02f2e-review.md
docs/phase-02f2f-review.md
```

The unchanged implementation review contains links to separately preserved design and E/F documents. A separate documentation checkpoint would be required to make those links available in a checkout containing only the proposed C commit. The preparation report is the sole authorized primary-worktree addition and remains outside the 11-file candidate.

## 7. Installed skills and application

The repository AGENTS.md and installed SKILL.md files were consulted along with relevant shared definition-of-done, floor guard, CLI, testing and security references. The actual installed paths and task-specific use are recorded below.

| Installed path | Applied procedure |
| --- | --- |
| `~/.codex/skills/using-agent-skills/SKILL.md` | Discovered skills, read instructions and enforced the owner-approved historical scope. |
| `~/.codex/skills/constraint-driven-development/SKILL.md` | Enforced exact hashes, inventory, test count, no suppression changes and scope preservation. |
| `~/.codex/skills/source-driven-development/SKILL.md` | Grounded reconstruction in the accepted ZIP, retained source, authoritative v2 and reviewed TMS contract. Identified the pinned stack. No new framework decisions or online retrieval were needed. |
| `~/.codex/skills/test-driven-development/SKILL.md` | Used existing accepted assertions and exact identities without writing or changing tests. Ran the entire suite. |
| `~/.codex/skills/git-workflow-and-versioning/SKILL.md` | Verified precise starting commit, local refs, index, disposable snapshot and preservation of all unrelated work. |
| `~/.codex/skills/code-review-and-quality/SKILL.md` | Reviewed historical diff, source boundaries, correctness, integration, maintainability, request caps and recovered output. |
| `~/.codex/skills/security-and-hardening/SKILL.md` | Reviewed exact bindings, scoped transport, persistence, privacy and production isolation; enforced loopback-only sandbox. |
| `~/.codex/skills/integration-test-planner/SKILL.md` | Mapped S01–S13 to actual journal, SQLite, alarm, intercepted fetch and restart behavior, including failures. |
| `~/.codex/skills/verification-before-completion/SKILL.md` | Ran all six commands, compared identities and accounting, and rechecked exact candidate and working-tree bytes. |

## 8. Stop boundary

The candidate is ready for separate owner review and local commit approval. No files were staged in either checkout, no commit created, no remote fetch or push performed, no branch changed, no provider requests or real shipment mutations executed, no live authorization or activation created, no hosted inference, deployment or Phase 02G work performed. No dependencies were added and additional expenditure remains zero. All existing application source and evidence were preserved.
