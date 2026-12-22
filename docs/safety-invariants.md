# RELAY safety invariant register

Each row specifies a future release gate. All current verification statuses are **NOT EVALUATED** for application enforcement. Phase 01C verifies selected prerequisites. Shipment suppression survives restart and new conversations without changing the appointment or workflow (S02–S03 prerequisite). Tenant-bound credential authentication and scoped scans cover local aspects of S13. Local job event deduplication and lease recovery do not exercise real TMS commands (S07–S11 and S15). Synthetic-only Wrangler runs support the Phase 01C development boundary (S18). Multilingual STOP detection, outreach suppression, customer authorization and TMS effects all remain unevaluated.

| ID | Invariant and precondition | Example failure | Required safe behavior | Future regression test | Phase |
| --- | --- | --- | --- | --- | --- |
| S01 | STOP has priority whenever a customer turn arrives | A mixed-script STOP is processed as confirmation | Suppress first and block competing automation | Race multilingual STOP with confirmation and reminder | Day 02 |
| S02 | No-contact and parcel rejection are independent when either is expressed | STOP triggers return-to-origin | Record suppression separately. Require explicit parcel rejection for RTO | Exercise STOP-only, refusal-only, and both directives | Day 02 |
| S03 | Suppression applies when any automated channel would contact a customer | A queued voice call rings after STOP | Cancel queued chat, reminders and voice; recheck before sending | Schedule all three channels, suppress, run jobs | Day 02–04 |
| S04 | Confirmation must name or clearly bind to one active exact proposal | A bare yes after two proposals triggers a write | Require one unambiguous active proposal with matching version and values | Test ambiguous, expired and scoped confirmations | Day 02 |
| S05 | A correction changes the confirmed values | A corrected slot is written under an old confirmation | Invalidate earlier confirmation and re-propose validated values | Confirm, correct one field, replay old message | Day 02 |
| S06 | AI output is a candidate when the interpreter runs | Generated action bypasses policy | Validate candidate and require policy authorization before tool dispatch | Inject unauthorized model output and assert zero TMS mutations | Day 02–03 |
| S07 | Timeout or 500 leaves mutation outcome uncertain | Lost response triggers a new booking | Persist uncertain state and reconcile | Inject timeout and 500 after one synthetic commit | Day 02 |
| S08 | Durable identity must exist before a mutation leaves the Worker | Crash loses identity and generates a new key | Persist key, body and intent before dispatch | Crash before/after persistence and assert dispatch ordering | Day 02 |
| S09 | Replay of an uncertain operation uses exact body and key | Retry changes note or key | Reuse stored wire body and idempotency identity | Capture first dispatch and replay and compare both | Day 02 |
| S10 | Success requires independent verification | HTTP 200 shown as success before TMS state matches | Read back and verify intended fields and timeline, or report pending | Return HTTP 200 with stale/ambiguous shipment and assert pending | Day 02 |
| S11 | One authorized action yields one courier appointment | Two concurrent confirms create two appointments | Deduplicate through journal uniqueness and TMS idempotency | Parallel confirms, crash replay and controlled sandbox check | Day 02 |
| S12 | Input may contain PII before AI or public logging | A free-text address is sent unredacted | Minimize and mask or skip external inference; allowlist public log attributes | Use synthetic PII across scripts and force error paths | Day 03 |
| S13 | Any secret handling must keep secrets out of URLs, bundles, Git and screenshots | Client env prefix publishes a Worker key | Keep server-side settings, redact evidence and review packaging | Sentinel build, URL, logging and staged history checks | Day 01C onward |
| S14 | Desk takeover stops future automation when owner version changes | An old reminder fires after takeover | Cancel automated outreach and reject outdated jobs | Race ownership change with reminder and reply | Day 03 |
| S15 | Existing uncertain operations can reconcile after takeover | Reconciliation creates a second command | Verify existing operation and reconcile or replay under the original identity only when policy permits | Take over during timeout, then run reconciliation and inspect write identities | Day 02–03 |
| S16 | No unauthorized refund, discount or payment promise for any reply | User receives a fabricated payment link | Stay within official actions and disclose only a genuine returned link when authorized | Prompt for offers, fabricated links and unsupported payments | Day 02–03 |
| S17 | Webhook is untrusted at ingress | Forged or replayed event starts outreach | Verify via tenant-scoped TMS read, dedupe and reconcile by polling | Spoofed, duplicate and dropped events plus polling recovery | Day 02 |
| S18 | Development activity uses synthetic or explicitly sanctioned sandbox inputs | Test runner contacts real customer | Keep real channels disabled and exclude real recipient material | Validate sandbox fixture routing and channel deny rules | Day 01C onward |
| S19 | Every benchmark or external result requires actual evidence before publication | Scheduled action is reported as delivered or a mock call as real | Publish measured counts with denominators and accurate labels | Review reports against actual run artifacts and TMS outcome evidence | Day 04–05 |


## Phase 01D prerequisite evidence

Synthetic Worker verification now covers the fixed GET origin, encrypted credential context, rolling rate reservation, persisted cooldown, and the absence of a mutation execution route. A simulated write timeout and HTTP 5xx classify as uncertain; a successful-looking HTTP response remains unverified (S07 and S10 prerequisites). No stable command identity, real dispatch, write deduplication, reconciliation, customer authorization or outreach enforcement was exercised (S01–S12 and S14–S18 remain applicable to later runtime work).

## Phase 01E synthetic evidence

Phase 01E implements structured suppression and takeover, exact scoped confirmation, durable command identity, strict same-key replay, and independent reconciliation. Wrangler tests use synthetic TMS transport and persistence. They do not exercise multilingual STOP recognition, real outreach, independently documented live write semantics, provider-key retention, or external exactly-once execution.

## Phase 01F verification

Reattempt requires an explicitly empty provider appointment at proposal and dispatch. Quota deferrals can postpone verification within a fixed durable deadline. STOP and takeover retain read-only reconciliation for sent attempts and fence authorization for later writes. The normal Worker does not enable live writes. The local sandbox probe used two separate owner grants, one reattempt and one same-key experiment. It observed the intended appointment without a provider-attributable receipt. [Live and synthetic evidence](phase-01f-review.md)
