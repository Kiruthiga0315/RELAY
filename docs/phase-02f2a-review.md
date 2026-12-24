# RELAY Phase 02F.2a isolated native verification runner

## Starting state and governing evidence

The approved clean checkout was `main` at `fd55e4de4db6443195f68525108808e956e420dc`, parent `613fa12f81318cce3aadf69dc24cd4be75c0273c`. It was six commits ahead of local `origin/main`. All four migration ancestors remain reachable. The v2 SHA-256 remains `6a8e57bdec38b6287788b12dbb212c2de7950f5d895dd12a37a7fda025d4f2fd`. The 61-file Phase 02F.1 audit and accepted earlier digests were verified unchanged. The owner-only template remains unmodified, unauthorized and unpopulated.

The local provider contract documents the fixed Dellivery sandbox HTTPS origin, Bearer, filtered NDR and shipment GETs, a 30 rpm per-key limit, Retry-After on 429, and retries for 5xx. The approved Phase 02F.2 plan scopes the first candidate round to A01/B01 and local C01. The Phase 01F bridge produced separately classified historical evidence. Its bridge and mutation paths were not used for this runner. [Provider contract](tms-contract.md) · [Historical probe](phase-01f-review.md) · [Approved proposal](phase-02f2-sandbox-verification-plan.md)

## Architecture decision and native call path

`scripts/native-verification.ts` launches a dedicated loopback Wrangler Worker from `verification/native-worker.ts`. The Worker exports one isolated SQLite Durable Object, `NativeVerification`. Its supported CLI pins persistence under the OS account's `RELAY/.wrangler/native-verification-v1/state`, checks canonical paths and owner-only access, and has no alternate persistence argument. A lock prevents overlapping supported launchers. Normal exit and catchable cancellation release the lock after the Worker stops. An uncatchable crash can retain the fail-closed lock and leave a detached local process until it is stopped. No background job or actual provider path exists. Confirm process shutdown before owner-directed lock repair and retain the database. The local machine owner and direct edits to files or tooling are outside the trust boundary.

The isolated entry point requires exact loopback POST, a per-launch control token, synthetic mode, a selected synthetic manifest digest and the dedicated namespace. It has no application routes, production bindings, session issuance, operator grants, alarm or Cron. The default application, evaluator, customer authorization code, native transport implementation and production schema v6 are unchanged. An internal test helper accepts temporary stores to verify restart and concurrency with synthetic identities. This is outside the supported CLI argument surface.

```text
explicit local synthetic CLI + canonical selected manifest
  -> isolated Worker control and Durable Object scope
  -> immutable manifest binding and durable operation claim
  -> existing createTmsClient -> existing createReadTransport
  -> existing sqliteRateBudget reserve and one-use consumption
  -> existing native fixed-origin URL, Bearer, manual redirect and abort signal
  -> independently derived manifest wire comparison and durable start transaction
  -> recheck expiry, timeout and reservation freshness
  -> fixed in-process synthetic interceptor
  -> existing response parser, durable outcome and sanitized projection
```

The guard independently builds its expected wire URL from the approved path and ordered query. It compares the actual native transport request, method, body absence, exact headers and manual redirect policy. Extended fixture cases reject encoded substitutions, alternate origins or ports, duplicate queries, unsupported paths and a method-override header. The provider client is the same native application client. The Node process sends only the authenticated loopback control call. There is no Node provider client, network bridge or generic provider callback in the executable Worker. A missing interceptor fails before reservation and accounting.

## Authorization and manifest contract

Version 1 is synthetic-only and strictly parsed by `verification/manifest.ts`. It requires a canonical UUID, issued time, expiry, fixed synthetic credential reference, one synthetic AWB, ordered A01/B01/C01 subset, exact path and method, strict query and null body, predecessor list, operation and total allowance, two-second attempt limit, six-second operation limit and the accepted default rolling policy. The longest synthetic authorization is 15 minutes. A01 is required in a manifest. B01 and C01 may be omitted, and C01 requires both preceding operations. Per-read allowance is one through three. Total is one through six and cannot exceed the sum of read allowances. C01 records only local normalized evidence.

A syntactically valid manifest is insufficient. The CLI explicitly selects one synthetic manifest, the Worker checks its separately supplied canonical digest, and the durable object pins the first approved digest for the authorization identity. Changes in scope, expiry or cap under the same identity are rejected even when a later synthetic setup selects both digests. Reused manifests report the original authorization state and cannot reset consumption. The digest binds the selected artifact and does not establish an owner signature. The future live approval record and execution gate require separate owner action. [Future procedure](phase-02f2b-authorization-handoff.md)

## Accounting and isolation

Each operation is durably claimed once. B01 cannot start without both its own scope and durable A01 success. C01 performs no reservation or fetch. A started but unfinished operation is treated as interrupted, and no supported restart automatically retries it. Within one SQLite transaction, the final guard rechecks identity, expiry, predecessors, operation cap and total cap and inserts the next outbound-start row. Fetch is invoked only after that write and a final deadline and rate-reservation age check. A late grant can retain one consumed start with zero interceptor invocations. A failed accounting write stops egress. A response, invocation, timeout and unknown outcome have distinct evidence. No consumed start is refunded.

Every native attempt reserves and consumes applicable capacity. The verification singleton shares the existing 27-start rolling limit and durable cooldown across its synthetic authorizations. It is isolated from production state. Before future actual execution, the owner must establish exclusive credential use or demonstrably shared rate accounting with other applications. This runner permits another outbound start only after a recorded 429 or 5xx, within the existing native backoff and operation budget. Ambiguous or unobserved responses, connection loss, timeout, caller cancellation, authorization expiry, redirect, 401/403 and schema or occurrence mismatch stop the verification rather than broaden scope. A reserved native rate unit may remain charged even when final verification denies outbound execution.

The public output records a synthetic authorization reference, operation, sanitized endpoint template, method, approved cap, remaining allowance, ordinal, consumed timestamp, invocation evidence, response code and latency, rate disposition, retry observation and terminal decision. The separately persisted fixture invocation count independently corroborates each actual synthetic provider invocation. A crash can leave an unknown response after a known invocation. No row is promoted to a network claim from consumption alone. No actual transport, DNS, TLS, authentication, provider quota or sandbox response semantics were evaluated.

## Independent review and corrections

The read-only independent reviewer identified two P1 readiness findings. Cancellation while waiting for Wrangler readiness could leave the detached process running. The launcher now registers cancellation before spawn, observes it during readiness, waits for shutdown and retains handlers through cleanup. The startup regression checks the spawned process and process group are gone and the lock is removed.

A rate reservation could age out between the native reservation check and the added SQLite accounting. The final guard now checks the original reservation age and effective native deadline immediately after accounting. The added fixture verifies one consumed start and zero invocations after that age crosses the boundary. A temporary synthetic-only red reproduction isolates the original behavior with the final check removed. The review also led to an independent manifest URL comparison, a strict outbound header allowlist, and withholding of evidence from a changed authorization digest. A controlled late 429 reproduced a second start after the native attempt timed out. The guard now stops on the abort signal before a late response can reopen retry, discards that response body, and retains one timeout start with no additional retry. The runner's retry restriction preserves documented retryable 429 and 5xx responses while stopping connection loss and timeouts. No confirmed P0 or P1 remains within the verified synthetic scope.

## Retained release gates

Continuous NDR ingestion remains unimplemented and mandatory for Day 03 subject to owner approval. Repeated-NDR reopening remains unauthorized. F12 and F52 remain PARTIAL. C28 and C58 remain PARTIAL, with unsupported payment URLs withheld and prepaid conversion distinct from completed payment. Actual provider DNS, TLS, authenticated connectivity, receipt and quota semantics remain unevaluated. Organizer compatibility, scoring and timing, deployed logging privacy, production invitation, customer identity, session revocation and retention remain open. Pre-authentication durable tenant allocation remains P2. The Phase 02B P2 utility limitation and mandatory December 24 hosted AI incremental utility gate remain open. Actual hosted quality, latency and quota, private pilot outcomes, fluent-speaker review, formal accessibility and branch coverage remain unevaluated. Comprehensive license compliance remains partial.

Phase 02F.2b is **CONDITIONALLY READY FOR OWNER AUTHORIZATION**. The reviewed runner is synthetically verified. The initial live round still requires a named dedicated private scope, separate per-operation owner approval, exclusive key use or verified shared accounting, and an independently reviewed activation mechanism. Phase 02F.2b remains unstarted.

## Local synthetic use

For a disposable verification pass, run `npm run test:runtime -- --native-verification-only`. To exercise independent launcher processes, copy the audit's synthetic example manifest to a local scratch file, assign a fresh UUID and current issue and expiry times within the 15-minute limit, then run the following commands. The example is a synthetic fixture, with no live approval or credential material.

```bash
node scripts/native-verification.ts --synthetic /tmp/relay-synthetic-manifest.json A01
node scripts/native-verification.ts --synthetic /tmp/relay-synthetic-manifest.json B01
node scripts/native-verification.ts --synthetic /tmp/relay-synthetic-manifest.json C01
node scripts/native-verification.ts --synthetic /tmp/relay-synthetic-manifest.json status
```

## Verification results

**COMPLETE within the authorized synthetic verification scope.** All six regression commands passed sequentially on the accepted baseline and final implementation. The same **348 test identities** passed by full name and file. The final run preserved **19 historical Wrangler sessions**, the separate synthetic sandbox probe, **43 accepted integration cases**, the **16 browser screenshot cases**, and **72 cutoff assertions**. Historic migration and rollback passed. The runner added **69 distinct runtime scenarios** across seven completed local verification Worker sessions and one additional cancelled startup. Independent CLI processes separately confirmed start retention, replay rejection, scoped continuation and explicit live-mode denial.

| Scenario | Durable starts | Interceptor invocations | Synthetic provider arrivals | Actual decision |
| --- | ---: | ---: | ---: | --- |
| Concurrent calls with one start left | 1 | 1 | 1 | One admitted and 11 denied |
| Full A01/B01 with two 503 retries each, then C01 | 6 | 6 | 6 | Caps exhausted, local C01 added zero |
| Timeout, response loss and connection failure | 1 each | 1 each | 1 each | Start retained and no retry |
| Late 429 after timeout | 1 | 1 | 1 | TIMEOUT, response discarded and no retry |
| Interruption directly after accounting | 1 | 0 | 0 | Consumed allowance retained across restart |
| Expired grant after accounting | 1 | 0 | 0 | Final egress guard rejects |
| 429 with one-second Retry-After | 2 | 2 | 2 | Authorized retry starts after the durable delay |
| Another manifest during shared cooldown | 0 | 0 | 0 | Denied before egress, same after restart |
| Redirect | 1 | 1 | 1 | Terminal response, no redirected request |
| Wrong method, method override, alternate origin or encoded scope | 0 | 0 | 0 | Wire rejected |
| Missing interceptor and live-mode request | 0 | 0 | 0 | Default deny |

The sanitized audit includes all scenario verdicts, lifecycle state, request counts, separate process evidence and durable outcome transcripts. Independent review checked both red reproductions and synthetic regressions. Privacy scans ran locally against the tracked candidate and audit text. The audit includes no actual AWB, provider credential, authorization capability, private manifest, runtime database or raw private response. The free dependency advisory check reported zero advisories. Additional dependencies and expenditure were zero.

## Skills applied

Paths below refer to the installed `~/.codex/skills` directory.

| Installed instructions | Contribution |
| --- | --- |
| `using-agent-skills/SKILL.md`, `context-engineering/SKILL.md` | Selected repo, checkpoint, prior phase, provider and owner scope records before changing code. |
| `constraint-driven-development/SKILL.md`, `verification-before-completion/SKILL.md` | Kept the existing regression floor, exact prior test inventory and sequential stable-build checks. |
| `architecture-review/SKILL.md`, `source-driven-development/SKILL.md`, `api-contract-checker/SKILL.md` | Documented the design before coding and reused the accepted native request construction, parser and bounded limiter. |
| `test-driven-development/SKILL.md`, `incremental-implementation/SKILL.md`, `integration-test-planner/SKILL.md` | Scoped synthetic scenarios to authorize, consume, intercept and inspect, then tested actual Worker and process restart behavior. |
| `security-and-hardening/SKILL.md`, `threat-modeling/SKILL.md` | Enforced least privilege, explicit digest selection, strict wire scope, isolation, and local evidence sanitization. |
| `systematic-debugging/SKILL.md`, `doubt-driven-development/SKILL.md`, `code-review-and-quality/SKILL.md` | Reproduced boundary and late-response failures, verified the safeguards and obtained an independent local review. |
| `documentation-and-adrs/SKILL.md` | Recorded the isolation decision and the separate unresolved owner authorization requirements. |

## Acceptance matrix

| ID | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| R01 | Approved starting checkpoint verified | PASS | Checkpoint, ancestry and immutable digests |
| R02 | Authoritative v2 unchanged | PASS | Checkpoint, ancestry and immutable digests |
| R03 | Accepted evidence preserved | PASS | Checkpoint, ancestry and immutable digests |
| R04 | Applicable skills used | PASS | Recorded installed engineering skills |
| R05 | Baseline regression established | PASS | Baseline and final sequential regressions |
| R06 | Existing transport architecture inspected | PASS | Architecture trace and native client evidence |
| R07 | Native transport reused | PASS | Architecture trace and native client evidence |
| R08 | No alternative provider client | PASS | Architecture trace and native client evidence |
| R09 | Isolated verification execution | PASS | Isolated Worker, pinned launcher and negative application-route checks |
| R10 | Production storage isolation | PASS | Isolated Worker, pinned launcher and negative application-route checks |
| R11 | No production public runner route | PASS | Isolated Worker, pinned launcher and negative application-route checks |
| R12 | Strict manifest validation | PASS | Manifest rejection and digest binding cases |
| R13 | Explicit authorization boundary | PASS | Manifest rejection and digest binding cases |
| R14 | Exact credential scope | PASS | Manifest rejection and digest binding cases |
| R15 | Exact shipment scope | PASS | Manifest rejection and digest binding cases |
| R16 | Exact method scope | PASS | Manifest rejection and digest binding cases |
| R17 | Exact endpoint scope | PASS | Manifest rejection and digest binding cases |
| R18 | Exact query scope | PASS | Manifest rejection and digest binding cases |
| R19 | Fixed provider origin | PASS | Manifest rejection and digest binding cases |
| R20 | Redirect rejection | PASS | Manifest rejection and digest binding cases |
| R21 | Unsupported operations rejected | PASS | Manifest rejection and digest binding cases |
| R22 | Unauthorized mutations rejected | PASS | Manifest rejection and digest binding cases |
| R23 | Atomic per-operation allowance | PASS | Real SQLite starts, retries, timeout, loss, consumed-without-invocation and concurrent cap |
| R24 | Atomic total allowance | PASS | Real SQLite starts, retries, timeout, loss, consumed-without-invocation and concurrent cap |
| R25 | Retry-inclusive accounting | PASS | Real SQLite starts, retries, timeout, loss, consumed-without-invocation and concurrent cap |
| R26 | Timeout accounting | PASS | Real SQLite starts, retries, timeout, loss, consumed-without-invocation and concurrent cap |
| R27 | Lost-response accounting | PASS | Real SQLite starts, retries, timeout, loss, consumed-without-invocation and concurrent cap |
| R28 | Conservative interruption accounting | PASS | Real SQLite starts, retries, timeout, loss, consumed-without-invocation and concurrent cap |
| R29 | Concurrent cap enforcement | PASS | Real SQLite starts, retries, timeout, loss, consumed-without-invocation and concurrent cap |
| R30 | Restart persistence | PASS | Abrupt Worker restart, independent CLI processes and durable digest pin |
| R31 | Manifest replay protection | PASS | Abrupt Worker restart, independent CLI processes and durable digest pin |
| R32 | Changed-manifest rejection | PASS | Abrupt Worker restart, independent CLI processes and durable digest pin |
| R33 | Authorization expiry enforcement | PASS | Early expiry and retry expiry fixtures |
| R34 | Existing rate policy preserved | PASS | Existing per-key limiter, durable Retry-After and early and late freshness guards |
| R35 | Retry-After handling | PASS | Existing per-key limiter, durable Retry-After and early and late freshness guards |
| R36 | Rate reservation safety | PASS | Existing per-key limiter, durable Retry-After and early and late freshness guards |
| R37 | A01/B01 sequencing | PASS | A01/B01 prerequisites, terminal failures and local C01 |
| R38 | Stop conditions enforced | PASS | A01/B01 prerequisites, terminal failures and local C01 |
| R39 | C01 local-only | PASS | A01/B01 prerequisites, terminal failures and local C01 |
| R40 | Synthetic interception fail-closed | PASS | Missing interceptor and unsupported live mode return zero fetches |
| R41 | Actual live mode remains locked | PASS | Missing interceptor and unsupported live mode return zero fetches |
| R42 | Sanitized evidence | PASS | Sanitized evidence and separate interceptor counter |
| R43 | Actual fetch invocation evidence | PASS | Sanitized evidence and separate interceptor counter |
| R44 | At least 36 synthetic scenarios | PASS | Synthetic scenario matrix |
| R45 | Independent review complete | PASS | Independent review, fixes and corrective retests |
| R46 | No confirmed remaining P0/P1 | PASS | Independent review, fixes and corrective retests |
| R47 | All baseline tests preserved | PASS | Baseline and final sequential regressions |
| R48 | New tests passing | PASS | Baseline and final sequential regressions |
| R49 | All six regression commands passing | PASS | Baseline and final sequential regressions |
| R50 | Historical runtime verification preserved | PASS | Baseline and final sequential regressions |
| R51 | Migration and rollback preserved | PASS | Baseline and final sequential regressions |
| R52 | Zero actual provider requests | PASS | No real egress implementation, approved local commands and dependency check |
| R53 | Zero additional expenditure | PASS | No real egress implementation, approved local commands and dependency check |
| R54 | Phase 02F.2b authorization procedure documented | PASS | Public owner handoff and future execution gate |
| R55 | Phase boundaries preserved | PASS | No real egress implementation, approved local commands and dependency check |

55 PASS · 0 PARTIAL · 0 FAIL · 0 NOT EVALUATED · 0 NOT APPLICABLE
