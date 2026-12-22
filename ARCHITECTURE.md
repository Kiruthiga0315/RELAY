# RELAY architecture baseline

## Phase 01A

One TypeScript repository contains the browser entry point under `src/` and the Hono Worker entry point under `worker/`. Vite builds the static frontend. Separate compiler configurations check browser code with DOM types and Worker code with Cloudflare runtime types. Vitest exercises HTTP requests against the real Hono application in Node. Wrangler points to the implemented entry point.

## Phase 01C implementation

Wrangler runs the Hono Worker locally. It serves built static assets from `dist/` and gives `/api/*` to Hono first. The `TENANTS` namespace points to `TenantCoordinator`; Wrangler migration `v1` creates a SQLite-backed class. The ordinary Worker has no public tenant or testing routes. A separate test entry point uses the same coordinator with authenticated fixed synthetic probes.

The server maps a credential to a Durable Object name using a purpose-tagged HMAC-SHA-256 with a stable identity key. The coordinator binds the derived identity to its named object and persists a versioned AES-GCM envelope with a random 96-bit nonce under a distinct key. Authenticated additional data binds the envelope to its tenant and the TMS-credential purpose. This scope identifies local storage; external credential validity and shipment ownership require later TMS checks.

### SQLite schema version 1

Each object owns one database. A synchronous SQLite transaction creates the initial tables and writes the version marker. Reinitialization checks the marker and preserves existing rows. An unknown version fails closed. Future changes must add explicit migrations.

| Table | Important fields, keys and indexes |
| --- | --- |
| `schema_version` | Singleton integer key (1), current version. |
| `tenant` | Singleton integer key (1), unique derived identity, authenticated encrypted credential envelope. |
| `shipments` | AWB primary key, contact status, independent voice consent, optional synthetic appointment. |
| `conversations` | Conversation ID primary key, AWB foreign key, workflow and version. AWB index supports shipment-wide suppression. |
| `events` | Integer primary key, category, optional conversation and job foreign keys, version and creation time. Unique job reference prevents duplicate synthetic effect rows. |
| `jobs` | Job ID primary key, unique dedupe key, fixed synthetic kind, due time, status, attempt count, lease expiry, timestamps and safe error category. Partial indexes support queued deadlines and running lease expiry. |

The test fixture persists a shipment and multiple conversations. Contact suppression belongs to the tenant's shipment and applies to future conversations for that AWB. It preserves workflow and appointments and invalidates the versions of existing conversations on the shipment. It does not restore contact permission. Cross-shipment or customer-level suppression requires validated identity data in a later phase. Voice consent remains a separate field and is not used to trigger any contact.

`transactionSync` groups versioned workflow changes and their audit rows. One matching expected version wins concurrent updates. The job admission path durably schedules a wake-up before inserting a new job, inside a bounded storage-only concurrency gate. A crash before insertion can leave an extra wake-up; a committed job already has one. The single object alarm selects at most three due queued jobs or expired running leases, reserves a recovery wake-up, and re-arms for the earliest remaining deadline. A 4-second lease allows recovery and the attempt limit is three. A unique event per job and terminal job completion commit in one transaction. Completed, failed and cancelled jobs do not execute again. This handler only changes local synthetic state.

Conversation handles are deferred to the evaluator phase. Issue random opaque handles with explicit tenant and conversation binding, bounded expiry and revocation. Invalid handles should reveal no case existence and must not allow a caller to select a tenant.

See [Phase 01C runtime evidence](docs/verification.md#phase-01c-verification). The SQLite and alarm primitives follow the [Cloudflare SQLite storage API](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/) and [Cloudflare alarms API](https://developers.cloudflare.com/durable-objects/api/alarms/).

## Phase 01D implementation

The tenant coordinator authenticates the encrypted credential with tenant AAD, checks that its HMAC identity matches the named object, and creates a GET-only client privately. RPC returns read results, never decrypted credentials. The client validates documented requests, encodes path segments and queries, hard-pins the official HTTPS origin, and does not follow redirects. Reads cover NDR paging, shipment status/timeline, and PIN serviceability.

NDR scans follow numeric `next_page` through `null`. They detect cursor cycles within a scan and preserve the first observed record for each `ndr_id`. Distinct events with the same AWB remain separate. The page budget defaults to 50 (maximum 100) per invocation and the operation deadline covers all pages. An unfinished scan returns partial events and either a candidate continuation or a terminal pagination error. Future durable callers must dedupe across independent resumed invocations and keep their own continuation history.

Application schema v2 atomically adds `tms_attempts` and its time index plus singleton `tms_cooldown`. The stable per-key object reserves just before dispatch using `transactionSync`. It prunes expired entries and returns a retry timestamp when the configured rolling count or cooldown would be exceeded. The default of 27 leaves three requests of headroom against the official limit. The maximum accepted setting is 30. A valid provider `Retry-After` is persisted without shortening; a missing or invalid 429 header gets a conservative 60-second cooldown. The allocator controls RELAY reservations, including read retries. Other applications sharing the key and requests already in flight are outside its control. There is no network wait inside a SQLite transaction or concurrency block.

Only safe GET methods have a transport path. Mutation builders validate and serialize exact bodies, while the write-outcome classifier evaluates synthetic observations without making requests. Phase 01E must persist those exact bytes and a stable idempotency key and establish authorization and independent reconciliation before any execution path exists.

## Planned architecture

- The Worker will serve frontend assets and API routes on Cloudflare Workers Free. A per-tenant SQLite-backed Durable Object will coordinate case state, ownership, concurrency, and background jobs.
- One conversation orchestrator will serve the customer application and official evaluation endpoints. Contact suppression and delivery decisions will have independent state. A suppression request will stop outreach across channels.
- An injectable semantic interpreter will extract typed candidates from minimized and redacted input, with conservative fallback when unavailable. Deterministic policy will validate, bind confirmation to exact proposed values, and authorize mutations.
- The command journal will persist stable identity before a TMS write. The TMS client will reuse that identity on an eligible retry. Independent reconciliation will read shipment state and verify the intended effect after a write, including when its response is uncertain.
- The operations console will display case and recovery evidence. The planned deployment uses Workers Free and a workers.dev URL, subject to quota verification.

## Component boundaries

```mermaid
flowchart LR
  Customer[React customer web chat] --> API[Hono Worker API]
  Desk[React operations console] --> API
  Judge[Official evaluation API client] --> API
  API --> Tenant[Per-tenant SQLite Durable Object]
  Tenant --> Flow[Shared conversation orchestrator]
  Flow --> Interpreter[Redacted semantic interpreter]
  Interpreter --> Policy[Deterministic policy and authorization]
  Policy --> Journal[Durable command journal]
  Journal --> Client[Per-key rate-limited TMS client]
  Client --> TMS[Official TMS sandbox]
  Journal --> Verify[Independent shipment reconciliation]
  Verify --> Client
  Verify --> Tenant
  Tenant --> Alarms[Durable Object alarms and job queue]
  Alarms --> Flow
  Alarms --> Verify
```

The React clients access the Worker API. A per-tenant Durable Object owns case state and policy decisions. Worker-side tenant routing and ownership checks apply before every case read or write. Judge setup uses the supplied key and returns an opaque handle bound to its tenant and conversation. Browser state, handles, and logs carry no TMS keys. The Worker serves static assets on Workers Free once deployment is in scope.

One orchestrator gives customer chat and evaluation the same transition, suppression, authorization and recovery rules. The interpreter emits typed candidates from minimized input and falls back to structured prompts or desk escalation on ambiguity. Central policy binds an explicit confirmation to exact validated fields, revalidates before command admission, and restricts the TMS client to authorized operations. Hosted model selection is deferred.

## Workflow and consent

| Workflow state | Meaning |
| --- | --- |
| NEW | Eligible event admitted for a tenant. |
| CONTACTED | First permitted outbound chat sent. |
| COLLECTING | Clarifying intent or gathering validated fields. |
| AWAITING_CONFIRMATION | One current, exact proposal is active. |
| COMMITTING | An authorized durable command has been admitted. |
| VERIFIED_RESOLVED | Independent TMS evidence confirms the intended effect. |
| NEEDS_HUMAN | Desk review is required. |
| WRITE_UNCERTAIN | Outcome is unknown, and the existing command requires reconciliation. |
| CLOSED_NO_REPLY | One reminder followed by handoff and eventual no-reply closure. |
| CLOSED_REFUSAL | Explicit refusal handled under policy. Track any resulting TMS action separately. |
| CLOSED_ABUSE | Interaction ended under the polite closure policy. |
| HUMAN_OWNED | Operator owns handling and automated outreach is blocked. |

Track consent independently as ALLOWED or SUPPRESSED. Optional voice consent can be UNKNOWN. A suppressed customer may still have an existing valid appointment. Suppression takes priority over interpretation and confirmation. Human takeover and STOP use the same durable ownership/version checks as the final dispatch gate. A request in flight can finish after suppression or takeover; reconcile that existing operation without admitting a new write.

## Planned tenant data model

Each row belongs to one tenant. Expose only authorized evidence with scope-appropriate masking. Retention decisions below define lifecycle intent; confirm exact windows with operations before a consented pilot.

| Entity | Tenant-scoped identity and uniqueness | Purpose, sensitive fields, retention |
| --- | --- | --- |
| Tenants | Unique opaque tenant ID; quota accounting also considers shared TMS keys | Store configuration and encrypted credential. Remove keys on offboarding. |
| Shipments | AWB unique per tenant; dedupe intake by NDR ID | Last authoritative outcome, timeline metadata, masked display reference. Expire case data after its agreed use. |
| Conversations | Unique opaque conversation ID; one active intake per eligible NDR | State, consent, owner and version. Keep suppression evidence for its policy lifetime. |
| Messages | Unique message ID per conversation | Direction, channel and minimized content. Minimize and expire customer text. |
| Proposals | Unique proposal ID; one active proposal per case | Exact fields, confirmation version and expiry. Restrict exact address and expire superseded records. |
| Commands | Unique operation identity and stable idempotency key | Canonical payload, status and evidence. Restrict or encrypt sensitive payloads and purge when replay and audit needs end. |
| Events | Append-only unique event ID and correlation reference | Sanitized transition, source and result. Retain bounded audit evidence. |
| Jobs | Unique dedupe key per logical scheduled action | Due time, state and ownership version. Keep terminal metadata only as needed for dedupe. |
| Brand configurations | Unique brand and version per tenant | Validated settings snapshot used by the case; retain relevant historical versions. |
| Usage | Unique measure and period per tenant | Request, model and cost totals with no message body. Aggregate for bounded reporting. |
| Voice sessions | Unique session ID per case and controlled attempt | Consent evidence, channel and outcome. No recording by default. |

## Concurrency and recovery

Use SQLite transactions for local compare-and-set on ownership, consent, proposal and command versions. Persist the operation identity, exact replayable body and stable key before dispatch. An external await can yield to another request and cannot be part of a local atomic transaction. Recheck eligibility at dispatch, keep suppression and takeover monotonic for queued outreach, and block conflicting commands while one is unresolved.

Bound TMS work per key, pace polling and retries, and prioritize interactive validation and reconciliation. The TMS client's read-back independently compares the intended state and relevant timeline. If the result stays uncertain, report pending and retain the command for exact replay or manual resolution. Alarms wake the tenant for bounded poll, one-reminder and reconciliation jobs. Webhook delivery is a hint and does not replace polling.

See [security policy](docs/security.md), [safety invariants](docs/safety-invariants.md), and [TMS contract](docs/tms-contract.md). Actual Worker execution and the SQLite foundation are verified locally. TMS transport, real reminders, command journaling, interpretation, and end-user workflows remain planned.

## Phase 01E implementation

The existing Durable Object also coordinates typed proposals, scoped confirmation, shipment-level mutation exclusivity and a fenced command journal. SQLite schema v3 adds encrypted proposals and commands, durable opt-out intents and NDR conflict quarantine. The same alarm coordinates synthetic jobs and scheduled command recovery. The normal Worker has no live mutation transport. See the [command lifecycle](docs/command-lifecycle.md) for transitions, attribution and migration details.

## Phase 01F local integration

The normal Worker configuration carries no live mutation grant. A separate loopback harness uses the actual tenant coordinator and shared journal with a narrowly scoped transport. The local bridge pins the official origin and prevents a duplicate send for each owner-approved probe. The journal’s v4 workflow cursor fences projection independently of immutable authorization, and recovery remains bounded during quota deferral. [Phase 01F integration evidence](docs/phase-01f-review.md)
