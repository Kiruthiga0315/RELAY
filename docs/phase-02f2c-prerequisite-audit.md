# RELAY Phase 02F.2c prerequisite dependency audit

**The 11 audited Phase 02F.2c files need 10 additional executable files to reproduce their runtime entry points, plus one unit test file to preserve all 363 accepted test identities.** These prerequisites belong to the earlier Phase 02F.2b activation and Phase 02F.2d evidence projection checkpoints. Both earlier checkpoints typechecked independently when reconstructed in order. The Phase 02F.2c synthetic acceptance still applies to its audited working-tree contents. A commit containing only those 11 files on the current HEAD fails typecheck.

## Checkpoint and method

The audit started on main at c48f2d26e517e0f13d1dfc4ccf3e53721e19a1a0 with an empty index, schema v6, and the evaluator disabled by default. The 11 Phase 02F.2c file hashes matched the final acceptance ZIP. There were 18 existing changes outside that inventory. The audit exported HEAD into disposable directories, applied the archived Phase 02F.2b patch and then the Phase 02F.2d patch, and overlaid the exact Phase 02F.2c file bytes for the forward checks. It created no Git commits or index entries, including in the disposable copies.

The Phase 02F.2b and 02F.2d patches applied in sequence and reconstructed all 17 prerequisite checkpoint paths. The Phase 02F.2b review document came from its archive alongside the 13-file implementation and handoff patch. The three paths shared with Phase 02F.2c matched their recorded pre-02F.2c file hashes. Every other B+D path matched the current working file byte for byte. The Phase 02F.2e review matched the archived copy and contributes no code. The Phase 02F.2f review is documentation only and matched its preserved baseline. [Phase 02F.2b review](phase-02f2b-review.md) · [Phase 02F.2d review](phase-02f2d-review.md) · [Phase 02F.2e review](phase-02f2e-review.md) · [Phase 02F.2f review](phase-02f2f-review.md)

## Dependency chain

The static import of native-activation.ts in tests/runtime/run.ts resolves before any command-line dispatch, including the synthetic-write-only branch. Native activation imports the approval parser, launcher, manifest and evidence types. The launcher selects the native Worker or launches native-live-runtime.ts by file path. The latter bundles the native-live-worker.ts fixture by path for synthetic activation cases. The fixture extends the native verification Worker, which constructs the runner. The runner imports the ledger, manifest and evidence projection. The ledger also imports the projection for safe status output. Restoring only native-activation.ts exposes multiple missing imports and exports. [Runtime dispatcher](../tests/runtime/run.ts) · [Activation tests](../tests/runtime/native-activation.ts) · [Launcher](../scripts/native-verification.ts) · [Workerd subprocess](../scripts/native-live-runtime.ts) · [Runner](../verification/runner.ts)

Three paths carry both earlier and Phase 02F.2c changes. Use their archived Phase 02F.2b versions when reconstructing the prerequisite. The earlier tests/runtime/run.ts adds the native-activation import and suite dispatch. The earlier tsconfig.worker.json adds the native-live-worker.ts entry and tsconfig.tools.json excludes that Worker fixture from Node-only compilation. The final Phase 02F.2c bytes later add synthetic-write dispatch and the corresponding Worker and tools configuration. Taking those final shared-file bytes into the prerequisite early would import a guard fixture that the prerequisite does not contain. These three paths already count toward the 11 approved Phase 02F.2c files, so they do not increase the 10-file runtime dependency delta.

Separate file-path edges matter because TypeScript cannot enforce that files selected by a launcher string exist:

| Selector | Required entry |
| --- | --- |
| scripts/native-verification.ts, synthetic read-only mode | verification/native-worker.ts, supplied as the local Wrangler entry |
| scripts/native-verification.ts, activation fixtures | scripts/native-live-runtime.ts, started as a Workerd subprocess |
| scripts/native-live-runtime.ts, fixture mode | tests/runtime/native-live-worker.ts, bundled as the intercepted fixture |
| scripts/native-live-runtime.ts, separately authorized read-only mode | verification/native-worker.ts, present in the accepted earlier checkpoint. This mode was not exercised by this audit. |
| tests/runtime/synthetic-write.ts | tests/runtime/synthetic-write-worker.ts, bundled and intercepted locally |
| tests/runtime/run.ts, normal runtime suite | wrangler.jsonc selects worker/index.ts and built dist assets. The suite also loads tests/runtime/fixture.ts and Git-backed historical fixture sources. |
| scripts/sandbox-probe.ts | tests/runtime/sandbox-worker.ts, bundled for the existing synthetic sandbox check |

The unchanged dependencies already provided by HEAD include the worker TMS client and its contracts, transport and rate limiter, the tenant coordinator and customer channel, the customer, browser, evaluator and integration fixtures, and the sandbox probe. The project uses its existing package lock and Node/npm toolchain. Node SQLite is used by native-activation.ts. The normal runtime regression also requires the historical Git objects used by historicalFixture(), including the archived v1, v2, v3, v4 and v5 fixture commits. The separate four required migration ancestors remain reachable. For the full runtime command, build dist first. Chrome is only required for optional browser runs. The final appendix lists the exact source edges resolved from run.ts and the separate Worker entry points.

## Required inventory outside the 11 audited files

The following omissions were tested individually against the otherwise complete 21-file runtime closure. A typecheck pass in the last column identifies a runtime-by-path prerequisite.

| File | Status at starting HEAD | Original phase | Why required | Typecheck with this one file omitted or reverted |
| --- | --- | --- | --- | --- |
| scripts/native-approval.ts | New | 02F.2b | Shared approval and private-file parser imported by activation tests and both launchers. | Fails |
| scripts/native-live-runtime.ts | New | 02F.2b | Starts the isolated Workerd subprocess for intercepted activation cases. The launcher supplies its path at runtime. | Passes |
| scripts/native-verification.ts | Modified | 02F.2b | Exports the activation fixture launcher and selects the guarded runner entry point. HEAD lacks startLiveActivationFixture. | Fails |
| tests/runtime/native-activation.ts | New | 02F.2b, expanded by 02F.2d | Unconditional import from run.ts. Contains the accepted activation and projection scenarios. | Fails |
| tests/runtime/native-live-worker.ts | New | 02F.2b, expanded by 02F.2d | Intercepted Worker entry used by the launcher, including the projection and rollback fixtures. The TypeScript include silently tolerates an absent file. | Passes |
| verification/manifest.ts | Modified | 02F.2b | Supplies live manifest and approval formats, digest and scoping helpers referenced by launcher, fixture, Worker and runner. | Fails |
| verification/native-worker.ts | Modified | 02F.2b | Implements the activation boundary and protected fixture hooks required by native-live-worker.ts. | Fails |
| verification/ledger.ts | Modified | 02F.2b, expanded by 02F.2d | Durable activation accounting and typed evidence transactions. HEAD lacks the interface used by the accepted runner. | Fails |
| verification/runner.ts | Modified | 02F.2b, expanded by 02F.2d | Admits intercepted native reads, enforces scope, invokes projections and uses the accepted typed boundary. | Fails |
| verification/evidence.ts | New | 02F.2d | Supplies the bounded shipment/NDR projection, redacted view helpers and activation types. Imported by both runner and ledger. | Fails |

The eight compiler-detected files are insufficient for the runtime. The two path-loaded files close that gap. Add **tests/unit/native-evidence.test.ts**, new in Phase 02F.2d, to preserve the 15 accepted evidence unit cases. This file is independently discovered by Vitest and is outside the runtime import closure. The smallest test-preserving checkpoint therefore needs 11 additional paths outside the Phase 02F.2c inventory, for 22 executable, test and configuration paths in the combined delta.

## Optional for execution and preserved as evidence

| File | Attribution and relationship |
| --- | --- |
| docs/phase-02f2b-authorization-handoff.md | Phase 02F.2b authorization procedure. Part of the archived Phase 02F.2b patch and the complete historical checkpoint. |
| docs/phase-02f2b-review.md | Phase 02F.2b acceptance and read-only evidence. Archived alongside its implementation patch. |
| docs/phase-02f2d-review.md | Phase 02F.2d projection scope, limitations and accepted verification record. Part of the archived projection patch. |
| docs/phase-02f2e-review.md | Phase 02F.2e fresh read-only evidence. Document-only change and a review link from Phase 02F.2c. |
| docs/phase-02f2f-review.md | Phase 02F.2f timeline vocabulary finding. Document-only change and a review link from Phase 02F.2c. N30 remains PARTIAL. |
| docs/phase-02f2c-feasibility.md | Phase 02F.2c design feasibility and a review link from the implementation document. |
| docs/phase-02f2c-security-review.md | Phase 02F.2c independent design assessment and a review link from the implementation document. |

These seven documents complete the split of the 18 existing out-of-scope paths into 10 executable prerequisites, one accepted unit test and seven evidence documents. Preserve the documents independently of the compiler. The four review documents outside the complete B+D checkpoint and approved 11-file C inventory would still appear as untracked changes if those three checkpoints were committed. A docs-only change can be authorized separately if the owner wants the links available in the committed tree and a clean checkout.

## Verification and partial-commit risks

| Disposable snapshot | Fresh typecheck | Fresh unit tests or focused runtime |
| --- | --- | --- |
| Starting HEAD | Pass | Historical baseline |
| HEAD with archived Phase 02F.2b and its review | Pass | 348 unit tests passed |
| HEAD with Phase 02F.2d alone | Patch check failed | Earlier ledger and runner context required |
| Archived Phase 02F.2b then Phase 02F.2d | Pass | 363 unit tests passed. Read-only Worker, intercepted activation Worker and production Worker bundles resolved in memory. |
| HEAD plus only the 11 Phase 02F.2c files | Fails | Missing native-activation.ts at tests/runtime/run.ts |
| Same plus only native-activation.ts | Fails | Missing approval and projection modules and missing launcher and manifest exports |
| Audited Phase 02F.2c files with the 10-file runtime closure | Pass | 348 unit tests passed without the evidence unit test file. The synthetic write suite passed all 13 groups across 57 traces with zero outbound fallback calls. |
| Archived B+D then exact 11-file Phase 02F.2c overlay | Pass | 363 unit tests passed |

The synthetic write command ran under an OS sandbox that denied external networking and permitted local loopback. The audit did not re-run the full historical Wrangler regression or any live activation. The accepted B, D and C audits contain the full historical regression evidence. The in-memory bundle checks compiled entry points without executing their handlers.

Omitting either path-loaded file can yield a green typecheck followed by an activation-suite startup failure. Omitting the evidence unit test file removes 15 previously accepted identities. Applying Phase 02F.2d directly to HEAD misses the B ledger and runner prerequisites. Taking the current, mixed revisions of the shared files into a B-only commit introduces premature references to Phase 02F.2c. Conversely, taking current B-owned activation sources without their D changes would drop the accepted evidence-projection behavior. A partial commit therefore needs to be checked against its own tree, even when the current checkout passes tests.

## Commit order and acceptance boundary

1. Obtain separate owner authorization for the reconstructed Phase 02F.2b checkpoint. Its archived implementation and handoff patch has 13 paths and the accepted B review adds one. Use the earlier revisions reconstructed from the archived patch. This tree passed typecheck and its 348 unit tests independently.
2. Obtain separate authorization for the archived seven-path Phase 02F.2d patch on top of B. This tree passed typecheck and all 363 unit tests independently. Together B and D cover 17 unique paths. If the owner prefers a single prerequisite commit, the verified B+D reconstruction is a coherent candidate, subject to its own approved scope.
3. Apply the already-audited Phase 02F.2c delta after the prerequisite. Verify that the resulting 11 file blobs still match the final audit manifest. Keep the stand-alone review documents and private evidence outside that code delta unless authorized explicitly. A separate docs checkpoint can satisfy committed-tree link completeness and clean-working-tree expectations.

For each proposed checkpoint, compare exact changed paths and staged bytes to its accepted archive or reconstructed baseline, run the six repository regressions on a disposable checkout of that proposed tree using synthetic fixtures, and confirm the expected test identities and migration ancestry. The repository policy calls for fresh-context read-only review of consequential authorization, persistence and transport changes. The previous phase audits establish accepted evidence for their snapshots. They do not authorize staging, commits, live actions or an alternate scope.

## Privacy, provenance and preservation

The Phase 02F.2b, 02F.2d, 02F.2e and 02F.2c final audit ZIP digests matched the accepted values. The authoritative v2 digest remained 6a8e57bdec38b6287788b12dbb212c2de7950f5d895dd12a37a7fda025d4f2fd. All four migration ancestors remain reachable. A pattern scan of the 17 reconstructed B+D source, test, config and documentation paths found zero matches for private keys, common token formats, literal bearer capabilities, customer-session cookies, JWT-shaped values or credential-bearing URLs. The activation sources describe private manifests and receipts, and their test harness supplies synthetic values. No private credential, live manifest, approval receipt, ledger, runtime database or audit archive belongs in the prerequisite commits. This audit used the approved sanitized archive contents and did not access the private corpus.

The only working-tree addition is this audit. Existing source and evidence were preserved. No staging, commits, pushes, deployments, provider requests, live activation, shipment mutations or Phase 02G work occurred.

## Static source graph appendix

The TypeScript resolver found 21 workspace modules reachable through static imports from tests/runtime/run.ts. Including the separate Worker and subprocess entry points listed above, it resolved 58 workspace modules and 169 relative import edges, with no unresolved relative imports. Each line below lists the direct workspace edges for one module. Dashes identify modules with no relative imports. Bare imports resolve through the existing Node and Worker toolchain and installed dependencies, including Cloudflare Workers, esbuild, Hono, Miniflare and Zod. The independently discovered evidence unit test adds edges to worker/tms/contracts.ts and verification/evidence.ts, plus Vitest.

```text
scripts/native-approval.ts -> verification/manifest.ts
scripts/native-live-runtime.ts -> scripts/native-approval.ts
scripts/native-verification.ts -> scripts/native-approval.ts, verification/manifest.ts
scripts/sandbox-probe.ts -> -
src/customer/api.ts -> -
tests/runtime/commands.ts -> worker/tms/contracts.ts
tests/runtime/conversation.ts -> tests/runtime/commands.ts, tests/runtime/fixture.ts, worker/ai/calendar.ts, worker/conversation/contracts.ts
tests/runtime/customer-browser.ts -> src/customer/api.ts, tests/runtime/customer.ts
tests/runtime/customer.ts -> src/customer/api.ts
tests/runtime/evaluator.ts -> -
tests/runtime/fixture.ts -> tests/runtime/commands.ts, tests/runtime/conversation.ts, worker/app.ts, worker/commands/operator.ts, worker/conversation/contracts.ts, worker/customer/authorization.ts, worker/customer/contract.ts, worker/customer/state.ts, worker/evaluator/handle.ts, worker/tenant/coordinator.ts, worker/tenant/credentials.ts, worker/tenant/identity.ts, worker/tenant/schema.ts, worker/tms/contracts.ts, worker/tms/rate-limit.ts
tests/runtime/integration.ts -> src/customer/api.ts, tests/runtime/customer.ts
tests/runtime/native-activation.ts -> scripts/native-approval.ts, scripts/native-verification.ts, verification/evidence.ts, verification/manifest.ts
tests/runtime/native-live-worker.ts -> verification/manifest.ts, verification/native-worker.ts, worker/tms/contracts.ts
tests/runtime/native-verification.ts -> scripts/native-verification.ts, verification/manifest.ts
tests/runtime/run.ts -> tests/runtime/customer-browser.ts, tests/runtime/customer.ts, tests/runtime/evaluator.ts, tests/runtime/integration.ts, tests/runtime/native-activation.ts, tests/runtime/native-verification.ts, tests/runtime/sandbox-test.ts, tests/runtime/synthetic-write.ts
tests/runtime/sandbox-test.ts -> scripts/sandbox-probe.ts
tests/runtime/sandbox-worker.ts -> worker/commands/policy.ts, worker/tenant/coordinator.ts, worker/tenant/identity.ts, worker/tms/contracts.ts
tests/runtime/synthetic-write-worker.ts -> worker/commands/synthetic-write-grant.ts, worker/commands/synthetic-write.ts, worker/conversation/contracts.ts, worker/customer/authorization.ts, worker/customer/contract.ts, worker/customer/state.ts, worker/tenant/coordinator.ts, worker/tenant/credentials.ts, worker/tms/contracts.ts
tests/runtime/synthetic-write.ts -> worker/commands/synthetic-write-grant.ts, worker/conversation/contracts.ts
verification/evidence.ts -> worker/tms/contracts.ts
verification/ledger.ts -> verification/evidence.ts, verification/manifest.ts
verification/manifest.ts -> -
verification/native-worker.ts -> verification/manifest.ts, verification/runner.ts, worker/tms/transport.ts
verification/runner.ts -> verification/evidence.ts, verification/ledger.ts, verification/manifest.ts, worker/tms/client.ts, worker/tms/contracts.ts, worker/tms/rate-limit.ts, worker/tms/transport.ts
worker/ai/calendar.ts -> worker/ai/contracts.ts
worker/ai/contracts.ts -> -
worker/ai/interpreter.ts -> worker/ai/calendar.ts, worker/ai/contracts.ts, worker/ai/local.ts, worker/ai/privacy.ts
worker/ai/local.ts -> worker/ai/calendar.ts, worker/ai/contracts.ts
worker/ai/privacy.ts -> worker/ai/calendar.ts, worker/ai/contracts.ts
worker/app.ts -> worker/customer/routes.ts, worker/evaluator/routes.ts
worker/commands/journal.ts -> worker/commands/mutation.ts, worker/commands/operator.ts, worker/commands/policy.ts, worker/commands/synthetic-write.ts, worker/tenant/credentials.ts, worker/tenant/schema.ts, worker/tms/contracts.ts, worker/tms/errors.ts, worker/tms/transport.ts
worker/commands/mutation.ts -> worker/tms/contracts.ts, worker/tms/transport.ts
worker/commands/operator.ts -> -
worker/commands/policy.ts -> worker/tms/contracts.ts
worker/commands/synthetic-write-grant.ts -> worker/tms/contracts.ts
worker/commands/synthetic-write.ts -> worker/commands/policy.ts, worker/commands/synthetic-write-grant.ts, worker/tms/contracts.ts, worker/tms/rate-limit.ts, worker/tms/transport.ts
worker/conversation/contracts.ts -> worker/ai/calendar.ts, worker/ai/contracts.ts, worker/ai/local.ts
worker/conversation/orchestrator.ts -> worker/ai/calendar.ts, worker/ai/contracts.ts, worker/ai/interpreter.ts, worker/ai/local.ts, worker/commands/journal.ts, worker/commands/policy.ts, worker/conversation/contracts.ts, worker/conversation/responses.ts, worker/tms/contracts.ts
worker/conversation/responses.ts -> worker/conversation/contracts.ts
worker/customer/authorization.ts -> worker/tenant/credentials.ts
worker/customer/channel.ts -> worker/ai/calendar.ts, worker/conversation/contracts.ts, worker/conversation/orchestrator.ts, worker/customer/authorization.ts, worker/customer/contract.ts, worker/customer/state.ts, worker/tenant/credentials.ts, worker/tms/contracts.ts
worker/customer/contract.ts -> worker/conversation/contracts.ts
worker/customer/routes.ts -> worker/customer/authorization.ts, worker/customer/contract.ts, worker/tenant/identity.ts
worker/customer/state.ts -> worker/conversation/contracts.ts
worker/evaluator/handle.ts -> worker/tenant/credentials.ts
worker/evaluator/routes.ts -> worker/ai/contracts.ts, worker/evaluator/handle.ts, worker/tenant/identity.ts, worker/tms/contracts.ts, worker/tms/transport.ts
worker/evaluator/session.ts -> worker/ai/local.ts, worker/conversation/contracts.ts, worker/conversation/orchestrator.ts
worker/index.ts -> worker/app.ts, worker/tenant/coordinator.ts
worker/tenant/coordinator.ts -> worker/commands/journal.ts, worker/commands/operator.ts, worker/commands/policy.ts, worker/commands/synthetic-write.ts, worker/conversation/contracts.ts, worker/conversation/orchestrator.ts, worker/customer/authorization.ts, worker/customer/channel.ts, worker/customer/contract.ts, worker/evaluator/handle.ts, worker/evaluator/session.ts, worker/tenant/credentials.ts, worker/tenant/schema.ts, worker/tms/client.ts, worker/tms/contracts.ts, worker/tms/errors.ts, worker/tms/rate-limit.ts, worker/tms/transport.ts
worker/tenant/credentials.ts -> -
worker/tenant/identity.ts -> worker/tenant/coordinator.ts, worker/tenant/credentials.ts
worker/tenant/schema.ts -> worker/commands/policy.ts
worker/tms/client.ts -> worker/tms/contracts.ts, worker/tms/errors.ts, worker/tms/transport.ts
worker/tms/contracts.ts -> -
worker/tms/errors.ts -> -
worker/tms/rate-limit.ts -> worker/tms/transport.ts
worker/tms/transport.ts -> worker/tms/contracts.ts, worker/tms/errors.ts
```
