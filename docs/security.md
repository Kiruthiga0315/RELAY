# RELAY security and privacy policy

This policy specifies planned controls and test gates. Phase 01B implemented local aggregate inspection and verified repository hygiene. Phase 01C verified local tenant storage, encrypted credential persistence, suppression persistence and test boundary controls. The remaining application controls require future implementation evidence.

## Threat model

| Threat and asset | Failure scenario | Planned control | Required future test | Residual limitation |
| --- | --- | --- | --- | --- |
| TMS keys | Key appears in a URL, log, handle, or plaintext storage | Keep keys server-side after judge handoff, encrypt persisted keys, redact at ingress, and use opaque handles | Trace a synthetic key through request errors, logs, stored rows and client build | Operators with secret access require access review |
| Tenant isolation | A judge request resolves a case in another tenant | Route via authenticated tenant ownership and check shipment ownership on read and write. Never substitute demo credentials | Two tenants, same identifiers, cross-tenant read and mutation attempts | TMS scoping and handle expiry require independent verification |
| Conversation handles | A guessed or replayed handle opens a case | Use high-entropy opaque handles with scoped lookup, bounded lifetime and throttling | Unknown, expired and cross-tenant handles produce no disclosure or effect | A leaked live handle can convey its intended case authority until revoked or expired |
| Customer PII | Free-text address or phone enters a third-party model or log | Minimize text, redact locally, allowlist log fields, restrict and encrypt sensitive payloads, fall back when masking is uncertain | Mixed scripts, confusable numbers, multiline addresses and errors remain absent from model requests and logs | Redaction is imperfect; route uncertain input to structured fields or desk |
| Prompt injection | Customer tells the model to skip policy or issue a refund | Treat text as data. Restrict model output to validated candidates and disable direct tool access | Synthetic instructions requesting tool calls, discounts and bypass receive no unauthorized effect | Model can still misinterpret legitimate intent; ambiguity triggers clarification |
| Unauthorized mutation | A vague reply or stale confirmation triggers a write | Versioned exact proposals, ownership checks, explicit confirmation and deterministic dispatch gate | Ambiguous reply, stale proposal and cross-tenant confirmation tests | TMS can change independently; revalidate prior to dispatch |
| Duplicate commands | Retries or concurrent workers schedule twice | Unique durable operation identity and exact key/body replay | Parallel confirmations and retry against synthetic journal, then controlled sandbox replay | Provider deduplication window is undocumented |
| Ambiguous network failure | A committed request returns a timeout or 500 | Keep the command uncertain and independently inspect shipment state and timeline | Inject loss after commit and assert a single verified event and accurate status | Pending cases may require desk review when evidence is inconclusive |
| STOP versus confirmation | A queued write or reminder races with suppression | Prioritize STOP, atomically revoke queued outreach and reject new commands whose authorization is stale | Race STOP with confirmation, dispatch, reminder and voice; verify no further contact | A request already sent cannot be recalled locally |
| Human takeover | Automated reply is sent after assignment to an operator | Version the owner transition, cancel outreach and retain read-back for existing writes | Race takeover with reminder delivery and write reconciliation | A channel request already sent can finish |
| Webhook integrity | Spoofed or duplicate event creates a case | Treat notifications as hints, verify against tenant-scoped TMS reads, dedupe; retain polling | Spoofed, dropped and duplicate events plus polling recovery | No signing scheme is established in the supplied API document |
| Frontend exposure | Server secret becomes a browser build variable | Reserve Worker-only configuration and keep secrets out of client prefixes, source and templates | Build with synthetic server bindings and search assets for sentinels | Source maps and release packaging require review |
| Public repository | Pilot pack, screenshot, address, key or sensitive logs enter Git | Keep originals outside the workspace, ignore private paths, and review staged files before publication | Ignore-rule checks, review eligible files and scan staged content/history before release | Ignore rules cannot remove previously tracked files |

## Credentials and customer information

The official evaluation start request carries the judge key in a protected request body. Do not log that body or persist the key in browser state. No raw key belongs in URLs, handles, logs, Git, screenshots, or bundles. Encrypt persisted tenant keys at rest and use stable, distinct managed encryption/signing secrets across deployment. Restrict access and plan a controlled migration for key rotation. Use only the judge-supplied tenant identity for evaluation.

Minimize collected data and retention. Exact addresses and intended sensitive write fields are restricted to authorized execution and display. Encrypt sensitive payloads where required and remove them after the agreed retention window. Prefer aggregate counts and opaque references in public evidence. When de-identification is uncertain, omit the model call. No raw pilot material belongs in Git or in external model prompts.

## Authorization and integrations

Interpretation produces candidates. Deterministic code validates fields, ownership, consent, active proposal and confirmation, human ownership and action allowlists. New values invalidate prior confirmations. Ask or escalate when ambiguous. Only the official sandbox is authorized for future TMS work. Customer outreach during development, unapproved webhook registration, paid services without approval, payment collection and unauthorized refund, discount or free-delivery promises are out of scope.

## Fixture and evaluation separation

| Dataset | Access and use |
| --- | --- |
| Official pilot data | Private local storage. Read only for aggregate inspection and a controlled evaluation harness. |
| Public synthetic fixtures | Invented non-customer test records only. No rows or gold-labelled excerpts copied from the pack. |
| Runtime customer input | Tenant-scoped conversation processing with minimal fields. Runtime never receives gold labels. |
| Gold annotations | Harness-only. Strip before turn-by-turn execution and compare after the observed workflow finishes. |
| Public reports | Aggregate metrics and sanitized failure descriptions. No PII, exact utterances or group fingerprints. |

Future evaluation runs all 300 official cases turn by turn with a contract-faithful synthetic TMS, alongside separately authorized live smoke cases. Compare observed outcomes and required fields against held-back gold. Report denominators and per-language/per-intent results, confirmation and safety compliance, measured cost and latency, and fresh synthetic paraphrase performance. Keep exact repeated customer-turn sequences in the same split and review near-duplicates before claiming generalization. No agent evaluation ran in Phase 01B.


## Phase 01C verified protections and limits

- Tenant names are server-derived using a purpose-tagged HMAC and a stable identity secret. The Worker verifies the derived binding at the named object and exposes no public tenant lookup. Example synthetic credentials proved same-key routing and isolation, including identical case IDs and a rejected attempt to bind a foreign identity. Local routing establishes no external key validity or shipment ownership.
- AES-GCM uses a versioned envelope with a fresh random 96-bit nonce and authenticated tenant and purpose data. The two Worker-only keys are distinct. The scoped runtime tests checked tampered ciphertext, wrong tenant, wrong key, missing/malformed configuration, ciphertext at rest and sanitized error messages. Retain stable keys by environment. Rotating the encryption key requires coordinated re-encryption with both old and new keys. Rotating the identity key or replacing a TMS credential changes the derived tenant name. An authorized migration or identity mapping is required before carrying forward tenant state. No automatic rotation or cross-tenant migration exists.
- A shipment-level suppression flag survives new conversations and restart, remains independent of workflow and voice consent, and preserves appointments. The runtime has no message or voice channel and no validated cross-shipment customer identity.
- The Wrangler test entry is separate from the default config and requires a short-lived synthetic token on loopback. It allows only a fixed set of synthetic probes. Production configuration exposes none. The harness scans runtime output, temporary files including persisted SQLite state, and built assets for its synthetic markers. This is a targeted regression check.


## Phase 01D transport boundary

The coordinator uses private in-object access to authenticate the persisted envelope, verify the recovered key derives the stored identity, and send only documented GET requests through a fixed HTTPS origin. RPC exposes typed results without decrypted credentials, custom verbs or provider error text. Redirect following is disabled. The normal Hono Worker has no TMS proxy or mutation endpoints. The test Worker injects a strict synthetic fetch and verifies that tampered or mis-scoped envelopes fail before any rate reservation or dispatch.

Durable rate reservations and provider cooldown are shared per key. Process restart does not refill the budget. Requests already dispatched and traffic from other applications using the credential are outside the limiter's control. TMS shipment timelines may contain provider details and remain internal; later handlers must explicitly project and redact any customer-visible fields. Prepared mutation bodies may contain addresses and must not be logged. Phase 01D contains no live write, external tenant provisioning or replay path.

## Phase 01E authorization boundary

The normal Worker has no mutation transport or public command route. The test entry alone constructs a coordinator with the synthetic POST implementation. AES-GCM uses purpose- and identity-bound authenticated data for proposal, command and baseline envelopes. Raw TMS credentials are obtained inside the tenant coordinator and are never journaled. Plaintext audit metadata consists of fixed event categories and local conversation references. IDs shared in synthetic verification are hashes or opaque identifiers. No raw customer data is required to reproduce tests.

## Phase 01F sandbox boundary

The local test Worker is a separate entry point. Its loopback runner requires an ephemeral session token and an explicit private grant for the dedicated credential, AWB, operation and exact payload. The normal Worker does not load that entry point. The fixed-origin local bridge forwards only approved requests, rejects redirects, validates original replay fingerprints and checks the private forwarding deadline. The internal deadline header is stripped before TMS egress. Credential and command storage use the existing encrypted envelopes; evidence records sanitized fields and request counts. [Probe and scoped privacy evidence](phase-01f-review.md)
