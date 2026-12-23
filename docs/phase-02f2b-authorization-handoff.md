# RELAY Phase 02F.2b owner authorization procedure

**Proposed only. Phase 02F.2b remains unstarted and unauthorized.** Phase 02F.2a implements a synthetic-only runner. The current launcher has no live execution mode or real credential input. A flag, syntactically valid JSON or editable private template confers no live authorization.

## Proposed initial read-only round

Use the fixed origin in the [accepted sandbox plan](phase-02f2-sandbox-verification-plan.md), with manual redirects and one dedicated owner-approved sandbox credential. Record the actual private values outside Git and outside sanitized evidence.

| ID | Exact allowed operation | Outbound-start ceiling | Stop condition |
| --- | --- | ---: | --- |
| A01 | GET `/v1/shipments/<approved-awb>` with empty query and body | 3 including retries | Stop on authorization or scope mismatch, auth denial, redirect, incompatible shipment, schema failure, expiry or exhausted budget. |
| B01 | GET `/v1/ndr?status=open&page=1&per_page=50&awb=<approved-awb>` with empty body | 3 including retries | Requires independently approved B01 plus durable A01 success. Stop on missing or conflicting matching evidence, a nonterminal cursor, provider error outside retry policy, expiry or exhausted budget. |
| C01 | Local-only review of the normalized A01/B01 evidence | 0 | Requires both durable read outcomes. Leave unknown fields and receipt semantics unevaluated. |

The owner may approve fewer starts or only A01. The absolute proposed ceiling is six outbound starts and zero mutations. Optional paging, PIN checks, provider setup, webhook creation, and all POSTs, replays and cleanup mutations are excluded. Earlier approval for the Phase 01F bridge is unrelated to this scope.

## Exact owner decision and binding

1. Select the dedicated sandbox credential reference and exact dedicated test shipment. Review the plaintext reference locally without placing a key, AWB, raw response or capability in chat, Git or the public archive.
2. Approve A01 and B01 individually, including exact query, maximum starts, shared total, issue time, expiry, timeout and stop conditions. Record approval independently of the private draft manifest. A distinct explicit owner decision is required for a fresh authorization identity.
3. Bind the approved canonical manifest digest and identity to a trusted owner-controlled activation record. An authorized operator compares the reviewed bytes against that record before launch. Earlier runner code only compares synthetic digests and does not establish a cryptographic owner signature.
4. Approve exclusive use of the same provider key during verification or demonstrate genuinely shared quota accounting. Verify the existing 27-start rolling policy, reservation freshness and cooldown without weakening either the operation cap or the total cap. Do not run ordinary RELAY or another tool with that credential under an independent budget.
5. Approve the isolated native execution mechanism separately. Before enabling any live path, review and retest the exact native outbound boundary, durable counters, approved scopes, retry caps, redirect policy, and failure evidence. Phase 02F.2a deliberately leaves this future activation step unimplemented.
6. Select an owner-only private evidence location and retention policy. Keep the fixed isolated state and manifest approval record intact across restarts. The allowed reads are not permission to deploy, provision, enable the evaluator, issue a customer session or run organizer evaluation.

## Execution and stop procedure after future approval

Confirm the durable counter starts at the expected state. A new Worker or caller process must continue the same authorization ledger. Count each reserved outbound start durably before invoking the native transport, including retries. Never refund consumed allowance because of connection failure, interruption or loss of outcome evidence. Record invocation and response separately. Report remaining A01, B01 and total allowance from the durable store.

Stop immediately on a discrepancy, authorization or evidence persistence failure, or exhausted applicable cap. A failed A01 gates B01. A redirect is a terminal response and must never be followed. A 429 applies the durable cooldown and any approved retry must fit the remaining cap and deadline. The supported local launcher stops its Worker on SIGINT or SIGTERM. An uncatchable process death may leave the fail-closed lock. Before repairing that lock, an owner must verify the old process group is stopped and retain the ledger and evidence, rather than reset state.

Store actual private evidence separately, including the exact authorized scope and any returned data needed for review. The public summary should carry only sanitized templates, response classes, schema decisions, timings, estimated or measured counts, and limitations. Report actual DNS, TLS and provider connectivity only after an authorized native attempt establishes them.
