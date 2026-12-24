# RELAY Phase 02F.2b native read-only sandbox verification

**PARTIAL.** Both authorized native GETs succeeded and C01 completed locally. Authenticated native sandbox connectivity and the two approved response parsers were verified. The planned field-level contract comparison remains partial because the accepted evidence projection retained reason and appointment presence without their values. No extra GET was made.

## Starting checkpoint and activation

Stage B started on `main` at `c48f2d26e517e0f13d1dfc4ccf3e53721e19a1a0`, parent `fd55e4de4db6443195f68525108808e956e420dc`, seven commits ahead of local `origin/main`. The index was empty. The exact 13-file activation diff matched the accepted pre-execution audit byte for byte. All four required migration ancestors remained reachable. Production Worker code, dependency manifests and configuration were unchanged. The schema remains v6 and the evaluator remains disabled by default.

The owner privately confirmed exclusive credential use, reviewed the exact manifest and recorded the matching interactive receipt. The launcher and Worker rechecked digest, credential fingerprint, expiry and operation scope. The empty fixed private ledger and exact setup provenance matched the approved scope before activation. The local activation uses the existing TMS client and rate limiter, with Workerd fetch behind the final durable allowance, expiry, cancellation and exact-wire guard. The isolated runtime does not use the historical loopback provider bridge. [Owner authorization and scoped operations](phase-02f2b-authorization-handoff.md)

The first tool authorization attempt stopped before execution because automatic review could not complete. The resumed preflight verified the original receipt remained current and the ledger was empty. The retry of the tool approval succeeded. No provider allowance was consumed by the first tool approval attempt.

## Actual operation evidence

| Operation | Sanitized scope | Cap | Consumed | Fetches | Responses | HTTP | Elapsed | Retries | Remaining |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A01 | GET `/v1/shipments/<approved-awb>` | 3 | 1 | 1 | 1 | 200 | 135 ms | 0 | 2 |
| B01 | GET `/v1/ndr?status=open&page=1&per_page=50&awb=<approved-awb>` | 3 | 1 | 1 | 1 | 200 | 104 ms | 0 | 2 |
| C01 | Local normalization | 0 | 0 | 0 | 0 | — | — | 0 | 0 |
| Stage B total | Dedicated sandbox, exact approved scope | 6 | 2 | 2 | 2 | — | — | 0 | 4 |

A01 stopped after the first conclusive response. Typed parsing passed, the shipment matched exactly, status was NDR, opt-out was false, normalized payment mode was COD and the timeline had one entry. The next-attempt field was present.

B01 started after durable A01 success and stopped after its first conclusive response. Its first page contained one exact matching NDR event, no duplicate event IDs, a reason field and a terminal cursor. C01 confirmed the persisted comparison and consumed no starts. Native authenticated HTTPS was observed. The recorded times measure the guarded request to response observation in this local runtime. Standalone DNS or TLS probes were outside scope.

Two separate owner-authorized setup POSTs preceded Stage B. Tenant provisioning and synthetic NDR creation each returned HTTP 201 on one attempt. Those calls consumed zero Stage B read allowance. No additional provisioning, shipment mutation, hosted inference, organizer evaluation, customer contact, voice call, deployment, commit, push, dependency addition or expenditure occurred.

## Retention, privacy and release decision

Actual command and execution evidence are owner-private, with owner-only file and directory permissions. The sanitized audit carries endpoint templates, status, timing, eligibility and cursor decisions and counters. It excludes the private receipt, manifest, credential, shipment identifier, response payloads and SQLite files. The runtime exited and no launcher or runtime process was present after shutdown. The lock cleared and the live ledger, including all three terminal operations, remains intact. The original owner receipt and manifest were preserved. Completed operations cannot be replayed under that receipt, and the expiry remains in force.

The official PDF supports the two read paths, documented query and terminal cursor. Both responses passed the accepted typed parser. The persisted comparison does not establish the actual reason value, timeline timestamp fields, appointment contents, undocumented field presence, provider write semantics, receipt provenance, organizer compatibility or deployed connectivity. The Phase 01F appointment and replay trace remains historical. C28, C58, F12 and F52 remain PARTIAL, and all prior release gates remain open where applicable. [TMS contract inventory](tms-contract.md) · [Phase 01F trace](phase-01f-review.md)

**Phase 02F.2c recommendation — OPTIONAL.** One separately authorized protected mutation followed by independent GET could establish a native journaled attempt and a resulting observable appointment. It would change the dedicated sandbox shipment and could leave an appointment and timeline event without a reliable attribution receipt or reversal. The competition values write-back evidence, but local mutation evidence does not establish organizer or deployed behavior. The current field-evidence limitation and scope should be reviewed before any mutation decision. Phase 02F.2c and later phases remain unstarted.

## Final synthetic regressions

All six checks passed sequentially after the live runtime exited. `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run test:runtime`, and `git diff --check` returned exit zero. All 348 accepted unit test identities, 19 historical Wrangler sessions, the separate synthetic sandbox probe, 43 accepted integration scenarios, 16 browser screenshot cases, 72 cutoff assertions and 69 accepted runner scenarios were preserved. All 32 activation scenarios passed. The synthetic activation suite intercepted 16 fetches, including its separate B01 setup case, and sent no live provider requests. Historical migrations and rollback passed. No remaining P0/P1 was identified within the reviewed execution scope.

## Acceptance matrix

**37 PASS, 1 PARTIAL.** N30 retains the comparison gap described above.

| ID | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| N01 | Approved starting checkpoint verified | PASS | Git branch, index, parent and origin tracking verified |
| N02 | Authoritative v2 unchanged | PASS | SHA-256 checked before and after Stage A |
| N03 | Accepted evidence preserved | PASS | Recorded digests and ZIP integrity matched |
| N04 | Existing native transport reused | PASS | Shared createTmsClient, read transport, response parser and rate limiter |
| N05 | Minimal activation implementation | PASS | Isolated launcher, strict receipt and credential binding; no application behavior changes |
| N06 | Explicit owner approval binding | PASS | Test-only receipt, noninteractive denial, digest match and drift denial |
| N07 | Exact credential scope | PASS | Private file mode and credential reference/fingerprint/bearer tests |
| N08 | Exact shipment scope | PASS | Fixed manifest identifier, exact path and mismatch denial |
| N09 | Exact endpoint and query scope | PASS | Exact A01/B01 wire assertions and missing B01 filter denial |
| N10 | GET-only authorization | PASS | POST and unsupported-operation denials |
| N11 | Per-operation cap enforcement | PASS | Two-start operation cap while total capacity remains |
| N12 | Total cap enforcement | PASS | Two-start total cap while operation capacity remains |
| N13 | Retry-inclusive accounting | PASS | Durable 503/503/200 for both GETs and six starts total |
| N14 | Restart and replay protection | PASS | Restart, repeated request, concurrent claims and changed manifest identity tests |
| N15 | Existing rate policy preserved | PASS | Accepted rate and cooldown tests plus guard recheck |
| N16 | Cancellation and expiry safety | PASS | Expired receipt, cancellation in caller and launcher, late-429 tests |
| N17 | Redirect rejection | PASS | One recorded 302, no following fetch |
| N18 | Synthetic mode remains fail-closed | PASS | Wrong mode and missing interceptor with zero invocations |
| N19 | Production storage isolation | PASS | Dedicated fixed live store, application and diagnostic routes denied |
| N20 | All 69 accepted runner scenarios preserved | PASS | Exact archived identities and fresh verdicts |
| N21 | New activation scenarios pass | PASS | 32 cases; 16 total synthetic intercepts including one setup A01 |
| N22 | Independent activation review | PASS | Fresh read-only review and corrected snapshot re-review |
| N23 | No confirmed remaining P0/P1 | PASS | Corrected local synthetic scope |
| N24 | Mandatory owner approval gate respected | PASS | Original receipt verified before each step and allowance used only in order |
| N25 | Actual native authenticated connectivity | PASS | Both exact native Workerd HTTPS GETs received authenticated HTTP 200 |
| N26 | Actual shipment retrieval | PASS | A01 returned the exact shipment with NDR status and opted-out false |
| N27 | Actual shipment response parsing | PASS | Accepted typed shipment parser and eligibility predicate passed |
| N28 | Actual filtered NDR retrieval | PASS | B01 returned one exact matching open NDR on a terminal first page |
| N29 | Actual NDR response parsing | PASS | Accepted typed NDR parser passed with zero duplicate IDs and a present reason |
| N30 | Actual contract comparison | PARTIAL | C01 compared documented and normalized fields; literal reason and other raw field details were not retained |
| N31 | Actual request accounting | PASS | Two durable read starts, two invocations, two observed responses and no retries |
| N32 | Zero actual mutations | PASS | Zero shipment mutations; two earlier authorized setup POSTs accounted separately |
| N33 | Private evidence protected | PASS | Owner-only evidence and ledger verified; actual identifiers and secrets excluded from public audit |
| N34 | Runner stopped and activation disabled | PASS | Runner stopped, lock absent, all approved operations terminal, ledger preserved |
| N35 | All six final regression commands pass | PASS | All six sequential post-execution checks passed and historical identities matched |
| N36 | Migration and schema preservation | PASS | Four migration ancestors reachable, schema v6, migration and rollback pass |
| N37 | Zero additional expenditure | PASS | Free sandbox setup and reads; additional expenditure zero |
| N38 | Phase boundaries preserved | PASS | No extra provisioning, Git write, deployment or later phase |
