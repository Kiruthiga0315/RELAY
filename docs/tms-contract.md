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
