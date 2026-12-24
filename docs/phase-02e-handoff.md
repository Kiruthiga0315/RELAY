# RELAY Phase 02E handoff

Phase 02D adds a default-disabled evaluator adapter. It keeps customer transport, evaluator bearer capabilities and operator authorization separate. The next phase requires separate approval.

## Existing interfaces

The registered evaluator has exactly two POST hooks. `/api/eval/conversations` accepts `{awb,tms_api_key}` and returns `{conversation_id,messages:[{text}]}`. `/api/eval/conversations/{id}/messages` accepts `{text}` and returns `{messages:[{text}]}`. The id is a scoped evaluator bearer capability. Do not use evaluator initialization or a judge key as customer authentication. The official text-only route needs a replacement confirmation code because the caller sends no message identity or proposal reference.

A future authorized customer channel should resolve its own trusted tenant, conversation and customer permissions before using the shared internal RPCs:

- `startRecovery(awb, locale?)` opens one eligible logical recovery session.
- `processRecoveryTurn({id,messageId,expectedRevision,replyTo?,input})` accepts a typed, versioned turn.
- `getRecovery(id)` retrieves the authorized snapshot, active confirmation and deliverable status records.
- `takeOverRecovery(id, workflowRevision)` remains an operator operation behind separately checked authority.

## Customer transport boundaries

Bind customer identity to tenant, conversation and shipment server-side, with separate authorization on every access. Use stable per-client-message identity and keep its mapping to the trusted internal message ID across retries. Require the exact proposal reference and appropriate revision for confirmations and rejections. Do not associate an affirmative with whichever proposal happens to be current. Support trusted structured choices, dates, documented slots and exact address fields as typed by Phase 02C. Capture explicit voice preference as a separate action with no shipment proposal binding. The seven-minute recovery deadline remains fixed from admission.

Internal responses contain logical message IDs. Store delivery acknowledgments and deduplicate external sends by logical ID. Recheck global STOP, ownership, expiry and current proposal immediately before delivery. An old acknowledgment establishes prior delivery only. It does not authorize new outreach. Preserve the two-minute logical reminder and single reminder behavior. A no-reply escalation is an internal handoff. The evaluator's empty messages array is not evidence of a delivered message.

Treat a processing receipt as durable admission. Get status from the existing journal read-back. Keep verified, pending, uncertain and OBSERVED states distinct. Do not fabricate a payment link, treat prepaid mode as completed payment, or retry a conflicting command. The full pending and expiry behavior is recorded in the [Phase 02D review](phase-02d-review.md). Schema remains v6.

## Scope and retention

Future customer frontend and its authentication are separate work. Hosted inference, actual voice calls, operations dashboard, deployment and repeated-NDR redesign remain outside the evaluator checkpoint. No organizer evaluator execution, live provider validation or production observability check has occurred. The Phase 02B December 24 evaluation gate remains open.

The verified Phase 02D regression baseline is 348 automated cases, 17 Wrangler sessions and a separate synthetic private probe. The checked-in evaluator flag stays off. The next phase is conditionally ready for owner-authorized synthetic customer-channel work and has not started.

## Owner acceptance addendum for the local checkpoint

The owner accepted the Phase 02D evaluator behavior for synthetic integration and approved synthetic Phase 02E customer-channel development after the local checkpoint. This decision is recorded separately from the unchanged Phase 02D audit archive. The evaluator remains disabled by default.

- Organizer evaluator compatibility, scoring and actual request timeout remain **NOT EVALUATED**. Replacement confirmation codes, pending-response scoring and empty suppression replies remain release gates.
- Verify deployed bearer-path and response-body logging privacy and production admission and resource-exhaustion protections before release. Stolen valid bearer handles retain scoped access until expiry. Some transport retries are indistinguishable from intentional repeated input. Use stable client message identity and exact proposal references in the customer channel.
- Native sandbox and deployed connectivity, hosted model accuracy, latency and quota, private pilot outcomes and fluent-speaker review remain **NOT EVALUATED**.
- C28 and C58 remain owner-accepted **PARTIAL**. Withhold unsupported payment links and distinguish verified prepaid mode from completed payment. Recording voice consent does not authorize a call.
- The Phase 02B P2 AI utility limitation and December 24 incremental utility and privacy gate remain open. Repeated-NDR admission remains deferred to Phase 02F.
