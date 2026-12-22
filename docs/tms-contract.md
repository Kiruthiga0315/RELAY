# TMS and evaluation contract inventory

## Official sandbox reference

Source: owner-supplied Dellivery TMS API PDF, page 1, captured 22 December 2026. The documented base is `https://d2fx6o52qv8n2b.cloudfront.net`. The default authentication is `Authorization: Bearer <key>`. Tenant provisioning is the documented way to obtain a key. There were no live calls in Phase 01B.

The request shapes below list the fields documented in the API PDF. Optionality, response field types, success codes, operation-specific error codes and undocumented enum values remain unknown unless stated. An empty body shape means the document specifies an empty JSON object.

| Method and path | Auth and documented request | Documented response or effect | Access, idempotency and planned evidence |
| --- | --- | --- | --- |
| POST `/v1/sandbox/tenants` | Key bootstrap; JSON `name` | Issues a key. Full schema unknown | Mutating provisioning. Verify isolation with a separately authorized synthetic tenant. No endpoint-specific replay contract given. |
| GET `/v1/ndr` | Bearer; `status=open\|closed`, `page=1`, `per_page=50`; `awb` filters for one shipment | NDR events and `next_page` | Read. Verify pagination ends on `null`; dedupe by NDR identity. Supported maximum page size unknown. |
| GET `/v1/shipments/{awb}` | Bearer; AWB path parameter | Shipment, status, timeline | Read. This is the independent verification surface for shipment mutations. Status enum unknown. |
| POST `/v1/shipments/{awb}/reattempt` | Bearer; `date` in YYYY-MM-DD, `slot` of `morning\|afternoon\|evening`, `note` | Schedules new attempt; response schema unknown | Mutating; stable key and exact body. Read the shipment and timeline for exact date and slot and verify one intended effect. |
| POST `/v1/shipments/{awb}/address` | Bearer; `line1`, `landmark`, `city`, `pincode` | Changes address; response schema unknown | Mutating; stable key. Check serviceability first, then reconcile address and timeline. Confirm what read-back fields are available. |
| POST `/v1/shipments/{awb}/payment-mode` | Bearer; `mode: "prepaid"` | Changes payment mode; response schema unknown | Mutating; stable key. Verify shipment state and timeline. Kickoff describes the TMS sending the link; returned link field is unspecified. |
| POST `/v1/shipments/{awb}/rto` | Bearer; `reason` | Marks shipment for return; reason enum and response schema unknown | Mutating; stable key. Verify return state and timeline after explicit parcel rejection. |
| POST `/v1/shipments/{awb}/opt-out` | Bearer; `{}` | Opt-out; response schema unknown | Mutating; stable key. Persist local suppression immediately, then independently check TMS flag and timeline. |
| GET `/v1/pincodes/{pincode}` | Bearer; PIN path parameter | Serviceability; response schema unknown | Read. Enforce actual serviceability with recognized response fields before address mutation. |
| POST `/v1/webhooks` | Bearer; `url` | Registers delivery of `ndr.created` notifications; delivery/authentication schema unknown | Mutating setup with separate authorization. Verify delivery and polling recovery. Treat notices as hints. Registration replay behavior is unspecified. |
| POST `/v1/sandbox/ndr` | Bearer; `reason_code`, `language`, `customer_name` | Creates a test NDR; enum and response schema unknown | Mutating test setup. Use synthetic data and independently verify the resulting NDR under the same tenant. Creation replay behavior is unspecified. |

### Documented behavior and planned handling

- The PDF documents 30 requests per minute per key, HTTP 429 with `Retry-After`, retryable 5xx responses, and write support for `Idempotency-Key`. The kickoff confirms duplicate-scheduling risk and unreliable webhook delivery.
- RELAY will pace requests per key with headroom, follow `next_page` until `null`, and poll even with webhooks. Honor `Retry-After` when parseable and use bounded backoff with jitter for transient errors. A definitive non-retryable 4xx terminates the attempt under policy. A mutation timeout or 5xx leaves the result uncertain. Reconcile by fresh shipment read before a success claim or a permitted exact-body, same-key replay. Provider deduplication duration is unknown.
- Re-attempts run from today through three days ahead inclusive in IST, excluding Sundays, in one of the three documented slots. Validate the exact date again at dispatch. Six-digit format checking precedes PIN serviceability lookup; an unavailable lookup leaves validation pending.
- The v2 prior audit observed HTTP 200 for valid/serviceable, valid/unserviceable and invalid PIN checks with separate `valid` and `serviceable` flags. It also observed a synthetic re-attempt, same-key replay without another timeline event, and opt-out with the appointment preserved. These are earlier observations. The PDF does not specify those response shapes or replay guarantees for individual endpoints.

## Mandatory evaluator API

Source: registered dashboard problem statement, evaluation hook section. These are RELAY routes scheduled for Day 02. Loading the NDR and acting on messages must go through the evaluator's own tenant key and the shared customer orchestrator.

### POST `/api/eval/conversations`

Request:

```json
{"awb":"<real sandbox AWB>","tms_api_key":"<judge API key>"}
```

Response:

```json
{"conversation_id":"opaque-id","messages":[{"text":"reason-specific opening"}]}
```

Read the actual sandbox NDR with the provided key. Never substitute the demo key. Return a tenant-scoped opaque conversation handle with ownership checked on every access.

### POST `/api/eval/conversations/{id}/messages`

Request:

```json
{"text":"customer message"}
```

Response:

```json
{"messages":[{"text":"agent reply"}]}
```

The dashboard requires acting on the message, including any TMS write-back, before replying. Use the same consent and authorization rules as web chat. Verify any TMS effect before reporting success. If the outcome cannot be resolved within the request budget, keep the documented response shape and report truthful pending verification while the durable process continues. Dashboard wording does not specify the pending case; confirm evaluator expectations before release. Gate the routes by `EVAL_ENABLED`. Follow the documented inputs without additional evaluator authentication or demo UI login requirements.


## Phase 01D contract evidence and validation

The owner-provided one-page TMS PDF was inspected again for this phase. The base URL, Bearer authentication, 30 requests/minute/key, retry guidance and all eleven path and request shapes above match that source. No live GET, POST, provisioning, or webhook request was performed in Phase 01D. This implementation uses historical observations only where the PDF is incomplete, and uses synthetic fixtures for all new tests.

| Endpoint | Phase 01D application handling | Evidence boundary and unknowns |
| --- | --- | --- |
| GET `/v1/ndr` | Status, positive integer page, fixed size 50, optional AWB. Require `data` array, nonempty `ndr_id`, AWB, optional string `reason_code`, and positive integer or null `next_page`. | The PDF confirms query semantics and terminal cursor. `data` envelope and identifiers are supported by the earlier audit probe and pilot contract. Total count, other fields, event order and production error schemas are not relied on. |
| GET `/v1/shipments/{awb}` | Bound and encode AWB. Require nonblank status and a timeline array of objects. Check an echoed AWB if present; validate an optional opt-out boolean; treat optional next-attempt data and timeline entries as opaque internal values. | The PDF names shipment, status and timeline. Prior observations include `NDR`, `REATTEMPT_SCHEDULED` and opt-out. No complete status enum, event schema, or ownership proof is assumed. |
| GET `/v1/pincodes/{pincode}` | Six ASCII digits. Require both `valid` and `serviceable` booleans and reject contradictory positive serviceability for an invalid PIN. | These flags come from earlier observed responses; HTTP 200 alone is insufficient. |
| POST `/v1/shipments/{awb}/reattempt` | Prepare date, slot and note only. Real date, today through +3 days in IST, no Sundays; documented slots. | PDF request only. Earlier v2 observed one synthetic scheduling write and a same-key replay; response schema and retention are still unknown. No execution. |
| POST `/v1/shipments/{awb}/address` | Prepare line1, landmark, city and PIN only. Require each as an application-level input because optionality is unspecified. | PIN syntax provides no serviceability or customer authorization. No execution or response validation. |
| POST `/v1/shipments/{awb}/payment-mode` | Prepare lowercase `prepaid` only. | Link handling stays with TMS. Response fields and link delivery details remain unspecified. No execution. |
| POST `/v1/shipments/{awb}/rto` | Prepare a bounded, nonblank reason without an invented enum. | Explicit refusal remains a future authorization policy. Response unknown. No execution. |
| POST `/v1/shipments/{awb}/opt-out` | Prepare exactly `{}`. | Prior opt-out observation preserved appointment. No fixed response or replay guarantee assumed. No execution. |
| POST `/v1/sandbox/tenants` | Inventory only. | PDF lists `name`; key envelope and provisioning limits remain unspecified. No calls. |
| POST `/v1/sandbox/ndr` | Inventory only. | PDF lists `reason_code`, `language`, `customer_name`; enum and response unknown. No calls. |
| POST `/v1/webhooks` | Inventory only. | PDF lists `url` and `ndr.created`. Delivery and signing details remain unknown. No calls. |

Page scans use numeric cursor identity for loop detection and return `complete: false` on a cycle, later-page error, rate deferral, or page budget exhaustion. Repeated NDR IDs keep the first seen data even if later data differs. Future polling needs durable upsert/deduplication and continuation state across invocations.

Each GET is capped at 1 MiB of decoded JSON bytes, at most three attempts, a two-second attempt timer and a six-second operation deadline. Caller cancellation reaches fetch and the response reader. Temporary network failures, timeouts, 429 and 5xx may retry, with exponential delay and bounded jitter. Redirects, auth errors, definitive client errors, malformed JSON and invalid response shapes do not retry. The typed result carries a safe operation, code, dispatch stage and optional HTTP status/retry time. Provider text, URL identifiers and authorization values are excluded.

Valid Retry-After delta-seconds or canonical HTTP dates are respected. A past date does not impose a future hold. A missing or invalid 429 header defers for 60 seconds. A valid delay beyond the operation budget is returned as deferred and persists for subsequent same-key callers; extremely large deltas use the largest safely representable timestamp.

Prepared writes carry kind, AWB, POST, allowlisted relative path, content type and exact serialized bytes. There is no POST transport method. Synthetic outcome classification distinguishes not dispatched, deferred, supported provider rejections, responses awaiting independent verification, and uncertain outcomes such as timeout or 5xx. Future authorized replay must use the journal's persisted body and key without reconstruction. Provider retention duration is unknown.

## Phase 01E synthetic-only dispatch and reconciliation

An admitted encrypted request is the sole source for the internal synthetic POST. After dispatch all non-2xx responses, including 4xx, are uncertain absent stronger provider evidence. A 2xx marks the response unverified and the body is discarded. Independent GET predicates and keyed receipt shape are recorded in the [command lifecycle](command-lifecycle.md). Synthetic address, prepaid, RTO and receipt shapes are not live contract claims. No live read, mutation or replay took place.

## Phase 01F observed sandbox contract

The dedicated shipment returned an exact string AWB, status `NDR`, uppercase `COD`, boolean `opted_out: false`, explicit `next_attempt: null`, and a timeline entry with `event` and `at` strings. After the authorized reattempt the GET returned status `REATTEMPT_SCHEDULED` and the exact date and slot in `next_attempt`. No timeline ID or key field was available. The journal recorded `OBSERVED` and preserved the attribution limit.

The replay experiment used the original command and key. The independently read appointment, status, opt-out and two timeline entries remained equal. Provider key retention, replacement semantics and payment, address, RTO and opt-out writes remain outside this live evidence. The NDR filter returned the dedicated shipment and a terminal null cursor. The first two unfiltered pages returned 50 entries each and advanced from cursor 2 to cursor 3. [Full field comparison and trace](phase-01f-review.md)
