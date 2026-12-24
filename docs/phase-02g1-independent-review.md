# RELAY Phase 02G.1 independent review

**ACCEPTED for the tested synthetic scope.** A fresh-context, read-only reviewer independently tested the final `worker/conversation/contracts.ts` with SHA-256 `17f2e4d78fe6f22d9cad85c9845a565ac019e0080eb3b1efdf430dc188f1d144`. The reviewer read the owner mandate, original P1 reproduction, Git diff, tests and consent/command state paths. The reviewer used a separately authored loopback Miniflare and SQLite probe with explicit deny-all outbound interception. The original record and intermediate failures were kept as historical evidence.

## Adversarial results

| Independent test | Result |
| --- | --- |
| 85 independently generated predicate cases | All matched their expected suppression decision. |
| 170 real synthetic HTTP responses | 85 inputs through each route. All reached the expected persisted contact state. Every true STOP emitted zero automated replies. No new ordinary mutation starts and zero outbound escapes. |
| Restart and reminder | The six original-variant cases retained SUPPRESSED and emitted zero replies after restart and a reminder attempt. |
| READY and genuine uncertainty | STOP cancels a queued READY command before dispatch. The already-started uncertain command retained its identity and WRITE_UNCERTAIN with one ordinary POST total. Duplicate STOP remained silent. |
| Concurrent confirmation and STOP | Both race orders ended SUPPRESSED. STOP-first fenced confirmation. Confirmation-first persisted the command but suppressed it before dispatch under the tested cooldown. Neither started an ordinary POST. |
| Evaluator STOP after customer dispatch | The same existing command continued independent reconciliation and reached VERIFIED on attributable synthetic evidence. Both STOP responses were silent and the case retained one ordinary POST total. |
| Ownership and voice | Takeover remained owned. A prior voice permission could coexist with later global STOP. Neither scenario allowed a fresh voice grant after suppression. |

The reviewer initially blocked narrower candidates. Independently demonstrated issues included polite standalone STOP, unrelated sentence context, quoted or reported STOP, inline conditional and alternate-channel exceptions, and the line-wrap equivalent of a qualifier. Retained regressions cover those examples across the predicate and HTTP tests. The final probe deliberately included neighboring statements about labels/instructions, literal masking, colon-led report blocks and conditional punctuation on both channels.

## Findings and limits

The deterministic gate stays in the shared recognition path. Structured no-contact, proposal freshness, suppression persistence, command identity, existing locks, provider uncertainty and takeover keep their prior authorization boundaries. The reviewer verified the order of the source checks and production isolation. Neither consent nor a provider effect was inferred from model output. Intercepted provider evidence establishes only synthetic behavior. These results satisfy the local STOP component of registered M6. Deployed M6 and production outreach approval remain open.

The reviewer confirmed byte preservation of the existing 11 documents, no index changes, four migration ancestors, schema v6, disabled production customer/evaluator flags, and the unset native mutation flag. No credential, customer record, authorization capability, production configuration change or live connection was used to run the independent tests.

Supported multilingual phrases and ambiguous scope checks are finite. A standalone directive is actionable where its scope is clear. Unbalanced quotation, unsupported formatting or wording that qualifies or reports the directive can remain unsupported. Fluent-speaker review and deployed language behavior remain NOT EVALUATED. No confirmed P0/P1 remains in the evaluated scope of the final correction.

See [remediation and regression results](phase-02g1-safety-remediation-review.md) and the [acceptance matrix](phase-02g1-acceptance-matrix.md).
