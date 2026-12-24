# RELAY Phase 02F.2f timeline event contract investigation

**N30 remains PARTIAL.** The supplied Dellivery TMS sandbox API reference documents that a shipment GET returns a timeline. Its single page supplies no timeline entry schema, event vocabulary, or event semantics. No values were added to the allowlist.

## Findings

| Question | Finding |
| --- | --- |
| Is the timeline event field formally documented? | The shipment GET describes a timeline at the response level. The reference does not define the nested `event` field, its type, or an entry schema. |
| Is there an official enumeration? | No enumeration appears in the supplied reference. The documented `ndr.created` token is scoped to webhook notifications. The reference does not link it to the shipment GET timeline. |
| Does the documentation define event semantics? | The reference gives no timeline event meaning, ordering, attribution, or timestamp contract. Phase 01F observed `event` and `at` strings. That establishes observed shape only. |
| Can the projection recognize the observed type safely? | Yes. The shared parser accepts timeline entries as records of unknown values. The projection can report that `event` was a string and mark an unrecognized value `unsupported` without keeping it. It separately validates the allowlisted `at` timestamp. |
| Can synthetic tests demonstrate acceptance and withholding? | Yes for the current synthetic policy. Existing fixtures demonstrate accepted `ndr` and `reattempt` tokens, withholding of unknown values, and invalid timestamp handling. There is no documented shipment timeline token for a provider-contract positive test. |
| Can arbitrary response fields remain excluded? | Yes. The projection reads only `event` and `at` from the first 32 timeline entries and records truncation when applicable. The ledger stores the bounded projection. The public builder emits only type and retention state for these fields. |

Sources checked offline include the rendered and extracted single-page owner-supplied **Dellivery TMS API (sandbox)** reference, the [contract inventory](tms-contract.md), [shared shipment parser](../worker/tms/contracts.ts), [bounded projection](../verification/evidence.ts), and [verification ledger](../verification/ledger.ts).

The sanitized Phase 02F.2e audit confirms one untruncated timeline entry. The `event` field was classified as `string` and `unsupported`, with its exact value withheld. The `at` field was classified as `string` and `retained`. No event value was inferred from the sandbox setup operation, prior fixture tokens, or the webhook name. The local projection policy is distinct from the provider contract. [Phase 01F observations](phase-01f-review.md) · [Phase 02F.2d projection review](phase-02f2d-review.md) · [Phase 02F.2e fresh evidence](phase-02f2e-review.md)

## Verification and decision

- The focused synthetic suite passed all **61 tests** across `tests/unit/native-evidence.test.ts`, `tests/unit/phase-01f.test.ts`, and `tests/unit/tms.test.ts`.
- An offline check confirmed that both existing fixture tokens are retained, `ndr.created` is withheld when supplied as a synthetic shipment timeline value, and a valid timestamp is kept privately even when the event string is unsupported. It also confirmed that an unrelated nested payload is excluded and the public timeline retains neither exact values nor shipment identity.
- The Phase 02F.2e archive passed its integrity check with **21 entries** and SHA-256 `f8fd18f01831fdf657bcf30cf8a4a50f7dc697f0fb6ebbb40e9eabe057d2a240`. The archive review matches the repository copy. The historical Phase 02F.2b and Phase 02F.2d evidence digests matched.
- No implementation or test files changed, so the conditional six-command regression sequence was not required. The full N30 criterion still lacks a supported timeline event value and its provider-defined meaning. An official shipment timeline schema or equivalent authoritative clarification would be needed to establish a value for an allowlist review.

## Exact Phase 02F.2f inventory

| Change | File |
| --- | --- |
| Added | `docs/phase-02f2f-review.md` |

No provider requests, shipment mutations, provisioning, hosted inference, authorization receipts, deployment, staging, commit, or push occurred. Phase 02F.2c and Phase 02G remain unstarted.
