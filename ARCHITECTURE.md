# RELAY architecture baseline

## Phase 01A

One TypeScript repository contains the browser entry point under `src/` and the Hono Worker entry point under `worker/`. Vite builds the static frontend. Separate compiler configurations check browser code with DOM types and Worker code with Cloudflare runtime types. Vitest exercises HTTP requests against the real Hono application in Node. Wrangler points to the implemented entry point.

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

See [security policy](docs/security.md), [safety invariants](docs/safety-invariants.md), and [TMS contract](docs/tms-contract.md). Phase 01C is the gate for actual Worker execution and Durable Object persistence. All design components beyond the Phase 01A entry points remain planned.
