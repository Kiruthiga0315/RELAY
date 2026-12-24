# RELAY Phase 02G.1 acceptance matrix

Scope is synthetic verification of explicit contact revocation and previously accepted Day 02 behavior. The original [Phase 02G matrix](phase-02g-acceptance-matrix.md) is preserved as historical evidence.

| Gate | Result | Evidence and limit |
| --- | --- | --- |
| Original P1-G01 scope | PASS | Three original failures independently captured before the fix. Both HTTP routes now return zero automated replies, persist SUPPRESSED and start zero ordinary mutations. |
| Explicit directives and precedence | PASS | Anchored revocation and unsubscribe, case and whitespace, punctuation, recognized mixed clauses, standalone directives beside unrecognized neighboring sentences, and STOP alongside apparent confirmation, payment and scheduling requests. |
| Deterministic multilingual revocation | PASS for tested phrases | English, native Hindi and Tamil, Roman Hindi and Tamil, Hinglish, and mixed scripts. The synthetic phrases establish case coverage. Fluent-speaker validation and open-ended paraphrase coverage remain NOT EVALUATED. |
| False positives, scope and injection | PASS for tested phrases | Quoted, reported, metalinguistic, negated, interrogative, parcel refusal, call-only, delivery cancellation, substring and instruction-shaped controls. A recognized directive outside a bounded quotation remains actionable. Ambiguous quote or block scope retains the conservative interpretation. |
| Active proposal and apparently confirmed STOP | PASS | Both channels exercised with an active proposal. Customer stale revision/replay and a later attempt to confirm the removed proposal covered by HTTP integration. |
| STOP after confirmation and while a write is pending | PASS, synthetic | Accepted evaluator tests and independent synthetic HTTP verify that READY may cancel before dispatch, while a dispatched write keeps reconciliation and its original command identity. |
| Uncertain response, retained lock and no second ordinary write | PASS, synthetic | Existing command/runtime and F2c lock assertions plus independent synthetic HTTP show that suppression leaves one pre-existing ordinary write in WRITE_UNCERTAIN. It never implies that the provider rolled back or cancelled an operation. |
| Simultaneous confirmation and STOP | PASS, synthetic | Fresh independent races exercised STOP-first and confirmation-first with cooldown before dispatch. Durable SUPPRESSED, no newly emitted automated reply and zero ordinary POSTs. Existing alarm tests separately establish outcomes after dispatch has started. |
| Duplicate, restart and reminder | PASS, synthetic | Accepted duplicate fences and fresh duplicate customer turns, six restarted cases across both entry channels, stored state and zero new reminder replies. |
| Voice and human ownership | PASS, synthetic | Voice revocation and affirmative voice-consent controls, independent takeover check, post-STOP re-consent rejection and no unauthorized outreach. There is no actual voice transport measurement. |
| Existing re-enable policy | PASS, local scope | Replayed positive voice-consent baseline for an eligible case and negative expired, takeover and suppressed controls. Global contact suppression has no customer-text override. |
| Privacy and limits | PASS for this scope | No live egress, hosted adapter, consent-by-model, private raw material or actual identifiers in evidence. Synthetic opt-out accounting separated from ordinary writes. |
| Historical unit and runtime identities | PASS | See [remediation review](phase-02g1-safety-remediation-review.md) and the archive identity comparison. All 43 integration scenarios retained. Fresh assertions for 41 and historical browser evidence for two. |
| Fresh browser evaluation | NOT EVALUATED | Chrome exited before DevTools readiness. Isolated startup reproduced OS denial of Crashpad settings write and singleton socket directory creation. No relaxation applied. |
| Schema, migrations and rollback | PASS | Schema v6. Four ancestors reachable. Standard runtime replayed populated upgrades through v6 and injected v5/v6 rollbacks. |
| Production isolation | PASS locally | Production evaluator and customer channel disabled, native mutation flag unset. Mocked or intercepted operations only. |
| N30 | PARTIAL | Unknown timeline event vocabulary and attribution remain outside the approved projection. |
| C28 and C58 | PARTIAL | Provider contract does not support a trusted returned payment link. Prepaid mode remains distinct from payment. |
| F12 and F52 | PARTIAL | Existing webhook/provisioning contract and exact egress timing evidence limitations remain. |
| Hosted and deployment evidence | NOT EVALUATED | Hosted semantic quality, latency and quota, deployed connectivity, actual scoped native write and organizer scoring were not exercised. |

The local STOP evidence supersedes the STOP-specific failure in the old matrix. M6 is PARTIAL overall because deployed privacy, retention and operational evidence remain open. M3 remains PARTIAL. M1, M2 and M4 remain PARTIAL, M5, G1 and G2 remain FAIL, and B1–B3 remain PARTIAL. See the [closure assessment](day-02-final-closure-assessment.md).
