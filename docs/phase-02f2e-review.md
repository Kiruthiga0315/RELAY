# RELAY Phase 02F.2e fresh native read-only evidence

**PARTIAL.** Both authorized native reads and C01 completed. The new evidence established an explicitly null appointment, a retained timeline timestamp, and an exact recognized NDR reason held in private storage. The single shipment timeline entry had a string event value outside the reviewed allowlist. Its exact event type remains unknown, so **N30 remains PARTIAL**.

## Authorization and accounting

The owner personally recorded a fresh receipt covering one shipment GET and one exact filtered NDR GET on the existing dedicated sandbox shipment. The receipt, manifest digest, validity window, credential fingerprint, shipment binding and previously consumed ledger entries passed preflight. Phase 02F.2d matched the accepted 19-entry audit at SHA-256 `49b9dec0340115361077d386e12246cda5b3faf0599f3e073eb7d021de2aae9a`. The application and runner remained unchanged on `main` at `c48f2d26e517e0f13d1dfc4ccf3e53721e19a1a0`.

| Operation | Exact approved scope | Cap | Consumed | Invoked | Responses | HTTP | Elapsed | Retries | Remaining |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A01 | GET `/v1/shipments/<approved-awb>` | 1 | 1 | 1 | 1 | 200 | 162 ms | 0 | 0 |
| B01 | GET `/v1/ndr?status=open&page=1&per_page=50&awb=<approved-awb>` | 1 | 1 | 1 | 1 | 200 | 100 ms | 0 | 0 |
| C01 | Local comparison | 0 | 0 | 0 | 0 | — | — | 0 | 0 |
| Total | Fresh authorized scope | 2 | 2 | 2 | 2 | — | — | 0 | 0 |

B01 ran only after durable A01 success. The exact native Workerd path was used, with no follow-on page, broadened query, standalone provider probe or retry. C01 consumed no provider capacity. Earlier Phase 02F.2b reads and the earlier separate sandbox setup POSTs are historical activity. This phase added no provisioning and no shipment mutations.

## Fresh bounded evidence

- **A01.** Exact shipment identity matched. Status was NDR, opt-out was false, and payment normalized to COD. The appointment was explicitly null, so date and slot did not apply. The timeline had one untruncated entry. The `at` field was a validated string timestamp and was retained privately. The `event` field was a string outside the reviewed value allowlist and was withheld. The provider contract supplies no timeline attribution schema.
- **B01.** The guarded open query returned exactly one matching NDR on a terminal page. The parser confirmed event identity presence. Duplicate and conflicting event ID counts were both zero. The exact recognized reason code was verified in the private SQLite projection. Public reason classification remains unavailable because the official contract does not provide it.
- **C01.** Local comparison confirmed that the persisted projections match the redacted status output. The resulting shipment and NDR summaries use the existing Phase 02F.2d rules. The evidence is scoped to the new reads. The original Phase 02F.2b appointment value, timeline values, and exact reason remain unknown for that execution.

## Privacy and shutdown

The ledger and command evidence remain in the fixed owner-private location. The audit carries only endpoint templates, accounting, status, field types and retention states. The credential, AWB, event identifier, exact reason, exact timestamp, raw responses, SQLite files, manifest, receipt and authorization capabilities are excluded. The two historical Phase 02F.2b attempts and their legacy summaries remained available under the historical authorization. No new projection was added to those rows.

All three fresh operations are terminal and the two starts are consumed. The launcher cleared its lock after process-group shutdown. A separate process check found neither the launcher nor the runtime. The original owner authorization artifacts and fresh accounting remain preserved.

## Acceptance decision

Keep N30 PARTIAL. The new reads answered the appointment nullness and exact private reason questions and retained a bounded timeline timestamp. The event type did not survive the reviewed allowlist, so the timeline comparison is incomplete. Do not infer the withheld value from fixture vocabulary or from the sandbox setup. No further read or mutation is authorized by this audit.

## Independent review and regression

The fresh-context reviewer independently reconciled both read outcomes and their privacy limits using public-safe evidence. A narrower comparison can be accepted for the fields actually retained. This audit keeps the full N30 criterion partial because the timeline event value remains unresolved.

All six checks passed sequentially in synthetic mode. `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run test:runtime` and `git diff --check` exited zero. The run preserved all 363 accepted unit identities, 19 historical Wrangler sessions, the separate synthetic sandbox probe, 43 integration cases, 16 browser cases, 72 cutoff assertions, 69 runner cases and 38 activation cases. The integration comparison accounted for the fixture's one-day IST date shift relative to the archived 02F.1 observations, with all other fields matching after excluding timings. Historical migrations and rollback passed. All four required ancestors remain reachable. Schema remains v6 and the evaluator remains disabled by default.

No additional provisioning, retry, shipment mutation, hosted inference, organizer evaluation, customer outreach, voice call, deployment, staging, commit or push occurred. Phase 02F.2c and Phase 02G remain unstarted.

# Phase 02F.2e acceptance matrix

| ID | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| E01 | Exact accepted source and Git checkpoint | PASS | Accepted Phase 02F.2d patch and all unchanged baseline files verified. |
| E02 | Fresh receipt, credentials, scope and expiry | PASS | Approved exact manifest validated before the operations. |
| E03 | Private ledger and historical evidence preserved | PASS | Historical consumed starts and legacy summaries verified. No historical projection was backfilled. |
| E04 | A01 exact native shipment GET | PASS | One invoked Workerd GET, HTTP 200, exact matched identity and eligible shipment. |
| E05 | B01 conditional exact native filtered GET | PASS | Ran after conclusive A01. One native GET, HTTP 200 and terminal first page. |
| E06 | C01 local evidence comparison | PASS | Local terminal result and zero additional starts. |
| E07 | Per-operation and total caps, zero retry | PASS | Two charged starts, two invocations, two responses and zero remaining. |
| E08 | Shipment result and appointment nullness | PASS | NDR, opt-out false, COD and explicit null. Date and slot did not apply. |
| E09 | Timeline field projection | PARTIAL | String event value outside approved vocabulary; timestamp privately retained. |
| E10 | Exact recognized reason retained privately | PASS | Read-only private SQLite projection and sanitized result matched. |
| E11 | NDR identity, cursor and ambiguity evidence | PASS | Identity present, one exact record, terminal cursor, zero duplicate or conflicting IDs. |
| E12 | Public reason classification | NOT APPLICABLE | Official contract provides no reason taxonomy for public classification. |
| E13 | Private and public separation | PASS | No raw responses, identifiers, private projection values or authorization artifacts in audit. |
| E14 | Runtime shutdown and durable accounting | PASS | Runner exited, lock absent, no native launcher/runtime process, ledger preserved. |
| E15 | Sequential regressions and migration ancestry | PASS | Six exits zero, historical case identities preserved, v6 and default evaluator gate verified. |
| E16 | Phase boundaries | PASS | No new resources, mutations, additional provider starts, inference, outreach, deployment, staging, commit or push. |
| N30 | Actual provider contract comparison | PARTIAL | New attempt resolved reason and nullness but the timeline event type remained withheld. Historical Phase 02F.2b evidence remains as recorded. |
