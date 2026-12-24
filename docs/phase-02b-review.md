# RELAY Phase 02B semantic interpreter review

**Phase 02B COMPLETE. Phase 02C CONDITIONALLY READY for owner review.** The internal interpreter returns typed semantic candidates, safely abstains outside recognized patterns, and exposes an injectable model contract with bounded repair. No interpreter route, hosted model, TMS operation, or workflow change was introduced.

## Starting checkpoint and governing sources

Clean local `main` started at `65f8b6ccb0955e28dbb53e8964c7235de58554cd`, one ahead of parent and GitHub main `a29cb7ac2c6d17dbf4402d6d9c85f3c35d7a982d`. Read-only GitHub main lookup agreed with `origin/main`. All required historical migration ancestors remain reachable. Phase 02A audit digest `58ff4970ff2d7e13782db8d48bb9ac10acf060ccca79f53630cb2419cedaee40` matched.

The authoritative specification digest `6a8e57bdec38b6287788b12dbb212c2de7950f5d895dd12a37a7fda025d4f2fd` matched before and after. Sources were the registered competition requirements, local official TMS contract, client brief and kickoff, repository AGENTS.md, approved owner scope, v2 sections 4, 7–8, 11–12 and 14, Phase 02A review, Day 02 and Phase 02B handoffs, lifecycle and traceability. The official contract supplies the three slot values, Sunday exclusion, IST and the +3-day window. The interpreter implements the v2 candidate boundary and leaves the registered conversation/evaluator surface for later phases. No material conflict required altering the phase scope.

## Architecture and interface

| Source | Responsibility |
| --- | --- |
| `worker/ai/contracts.ts` | Strict Zod input and version-one candidate. Uniform nullable date/slot fields, typed language/script, intent, channel, confirmation, ambiguity, reason and typed references. Rejects unknown fields and contradictory combinations. |
| `worker/ai/local.ts` | Entire-utterance rules for clear English, Hindi, Hinglish, Tamil and romanized language, direct opt-out/channel distinctions, trusted confirmation context and explicit corrections. |
| `worker/ai/calendar.ts` | Locale-aware terms and numerals, noncoercive relative/ISO resolution in Asia/Kolkata with injected time and TMS-compatible slot names. |
| `worker/ai/privacy.ts` | Mask typed local fields and accept only complete, closed patterns before producing canonical model frames. An adapter receives generated fixed phrases and enums, not raw customer segments or the original-value map. |
| `worker/ai/interpreter.ts` | Local-first interpretation, versioned adapter prompt, grounding checks, deadline/cancellation, one repair, fallback and allowlisted diagnostics. |
| `tests/unit/semantic.test.ts` and `tests/unit/semantic-evaluation.test.ts` | Contract, privacy, negative, calendar, adversarial and measured multilingual evaluation. |

The interpreter imports no Worker entry point, TMS client, coordinator, credentials, dispatch logic or persistence. Schema v5 and the existing trusted RPCs are untouched. Its typed input includes only current text, injected clock and enum trusted context. The local reference array is sensitive, request-local data. Interpretations cannot issue calls, bind a real proposal, grant authority, change locks, or validate a payment, serviceability or provider result. See the exact [Phase 02C interface](phase-02c-handoff.md).

Synthetic example with trusted expected date context and epoch `1798088400000` (24 December 2026 05:00 UTC):

```json
{"message":"நாளை பிற்பகல் டெலிவரி செய்யுங்கள்.","context":{"expected":"date"},"referenceTime":1798088400000}
```

```json
{
  "candidate":{"version":1,"language":"ta","script":"tamil","intent":"reschedule","dateExpression":"tomorrow","slot":"afternoon","references":[],"addressFields":[],"confirmation":"none","channel":"none","ambiguous":false,"reason":"clear"},
  "deliveryDate":{"status":"valid","date":"2026-12-25"},
  "next":null,
  "diagnostics":{"source":"local","reason":"interpreted","modelCalls":0},
  "localReferences":[]
}
```

## Privacy and model containment

Locally mask labeled names, address/landmark/PIN fields, phone/email, tracking, links and credentials. Credential declarations consume the entire trailing field sequence. Unrecognized or obfuscated residual text, placeholder-like markup, address collection, and uncertain mixed/protected intent take the fallback. An exact full-utterance pattern is required to project a fixed model phrase. This disallows open-ended address/name suffixes even when their words are individually common. Model input contains the projected phrase, trusted enum context, non-identifying schedule metadata and current request UUID reference/kind pairs. A discarded field containing a recognized conflicting semantic cue also causes abstention. Diagnostics carry enums and counts only.

Patterns are limited and are not a comprehensive PII detector. Identifiable unlabeled addresses in any language should use structured input. Typed field originals are unverified and may themselves contain sensitive values. The address path does not invoke the model when trusted context requests address fields, and it skips empty or overlapping generated-placeholder fields. Require independently validated current-request originals before board-specific rendering or deterministic use.

`relay.semantic.v1` has no fixed model identifier or network client. The synthetic adapter tests capture and inspect every candidate model request. A single JSON object (4 KiB maximum) must satisfy strict types, enum, duplicate-key, scoped reference and cross-field checks. Timing candidates must match locally observed expressions. Topic must match the safe frame. Model output cannot emit protected confirmation, refusal or contact control candidates. Unknown or contradictory results request clarification. Only a schema/grounding failure may trigger the second call, using the original safe data and a small error enum. Timeout, cancellation, quota, unavailable or exception immediately fall back. Overall adapter wall-clock budget is at most three seconds.

## Synthetic evaluation

The 50 supplied seed utterances exercise ten intent/features per language/script set and the fixed expected fields. They are regression cases and were used when developing the rules. All **50/50** passed locally. Seven extra cases verify specific language/script pairs including Roman Hindi and mixed script. The evaluation fixture also records 37 separately labeled, novel synthetic paraphrases with the model disabled and no prompt demonstrations. Coverage misses were used to find broad, directly worded contact-preference and date/slot classes. The same slate was measured again for the final diagnostic; these figures are not a blind accuracy estimate. Initial intent result was 15/37. The final counts are:

| Language group | Intent exact | Date exact | Slot exact |
| --- | ---: | ---: | ---: |
| English | 4/7 | 1/2 | 1/2 |
| Hinglish | 3/6 | 1/1 | 1/1 |
| Hindi | 5/6 | 2/2 | 2/2 |
| Tamil | 3/6 | 2/2 | 2/2 |
| Roman Tamil | 2/6 | 1/2 | 1/2 |
| Roman Hindi | 1/3 | 0/2 | 0/2 |
| Mixed script | 3/3 | 2/2 | 2/2 |
| **Total** | **21/37** | **9/13** | **9/13** |

Date and slot count only cases with an independently labeled field, and abstention counts as a miss. Intent matches by family were reschedule 9/13, address correction 2/6, payment interest 2/5, opt-out 2/2, not ordered 1/2, rejection 1/3, channel preference 3/3, correction 0/1, parcel refusal 0/1, clarification 1/1. Sixteen intent misses were conservative abstentions at the privacy gate. Local classification or fallback was produced for every example, with zero unsafe protected-intent promotions on this slate. Remaining linguistic coverage is limited, particularly indirect phrasing and romanized variations. The 90% pilot target remains a later goal.

The fake model verified **5/5** language/script adapter cases, **14/14** invalid-response categories (two attempts per case), **14/14** captured masking scenarios, **3/3** additional multiword secret cases, **8/8** unsafe text suppression cases plus cross-turn references and removed-field STOP, **20/20** adversarial utterances, and **8/8** explicit forbidden schema keys. Exact time/slot fixtures and shared timeout, cancellation, fallback and architecture checks pass. These are local synthetic protocol/containment measurements. Actual hosted accuracy, latency, quota and private pilot end-to-end results were not measured.

## Independent adversarial review

A separate read-only Codex reviewer used synthetic capturing adapters and examined source/tests. The review reproduced these defects in intermediate snapshots and independently reran the original triggers against the corrected implementation.

| Finding | Severity | Correction |
| --- | --- | --- |
| A labelled multiword credential could leave a safe-looking remainder in a prompt. | P0 | Mask the credential tail in full and project only fixed frames. |
| An unlabeled address made of common allowed words could pass a per-token gate. | P0 | Require full recognized residual patterns. Emit only canonical semantic phrases with scoped IDs and enum metadata. |
| Question-form confirmation, refusal or opt-out could appear definitive. | P1 | Protected question forms trigger clarification. Time-specific polarity requires a reschedule proposal. |
| Masking could hide a conflicting STOP or negation cue. | P1 | Abstain when removed values carry protected cues. |
| Model could change intent families, turn inquiry into action interest, or pick one of mixed intents. | P1 | Require an exact topic/action frame and compatible locally extracted fields. Mixed and ungrounded text abstains. |
| Unscoped Hindi temporal correction could silently choose a future reading. | P1 | Require trusted scheduling context for these corrections. |
| Mismatched reason and intent, empty/nested labeled locals. | P2 | Enforce reason consistency and skip blank or nested reference fields. The parent regression covers the final address-field correction after the read-only retest. |

The reviewer reported no remaining confirmed P0 or P1 issues and 187 focused cases on that snapshot. The final local run includes the additional address-field regression. Residual limitations include narrow language patterns and benign false abstentions, transport behavior of any as-yet-unselected model, and fluent-speaker review. No private data reached the reviewer. No provider or model was contacted.

## Skills applied

Each installed file was opened locally. The exact installation paths below are written relative to the local home directory to avoid publishing a private machine path.

| Installed path | Contribution |
| --- | --- |
| `~/.codex/skills/using-agent-skills/SKILL.md` | Selected applicable installed skills and kept phase scope explicit. |
| `~/.codex/skills/context-engineering/SKILL.md` | Read approved source hierarchy and restricted model context to enums and current-turn features. |
| `~/.codex/skills/constraint-driven-development/SKILL.md` | Enforced zero budget, no live calls, bounded input/output, fixed deadline and two-call cap. |
| `~/.codex/skills/architecture-review/SKILL.md` | Kept the interpreter detached from route, storage and dispatch. |
| `~/.codex/skills/source-driven-development/SKILL.md` | Cross-checked official slots, date rules, requirements, v2 and repo conventions. |
| `~/.codex/skills/test-driven-development/SKILL.md` | The initial seven-case test file failed to load before implementation. Added targeted red/green regressions during review. |
| `~/.codex/skills/incremental-implementation/SKILL.md` | Implemented contract, calendar/redaction, extraction, adapter and evidence as small slices. |
| `~/.codex/skills/security-and-hardening/SKILL.md` | Minimized sensitive inputs, restricted authority and excluded raw model data from diagnostics. |
| `~/.codex/skills/threat-modeling/SKILL.md` | Tested the customer/model trust boundaries, forged IDs and privacy leakage. |
| `~/.codex/skills/doubt-driven-development/SKILL.md` | Used independent synthetic reproductions to challenge privacy and semantic claims. |
| `~/.codex/skills/code-review-and-quality/SKILL.md` | Applied read-only adversarial review and prioritized verified defect fixes. |
| `~/.codex/skills/documentation-and-adrs/SKILL.md` | Recorded scope, decisions, interface, limitations and next-phase boundary. |
| `~/.codex/skills/verification-before-completion/SKILL.md` | Fresh baseline and final commands, inventory comparison and archive inspection. |
| `~/.codex/skills/prompt-optimization/SKILL.md` | Applied its concise instructions, domain fidelity and explicit constraints to the versioned prompt. |

No dedicated installed Worker model-provider, multilingual NLP, or structured-output skill was discovered under the project/home catalog. The existing Zod/TypeScript patterns and user-provided authoritative requirements were used. No model or skill was downloaded. Debugging followed focused failing synthetic reproductions without changes to runtime dependencies.

## Regression and repository evidence

| Command | Baseline exit | Final exit | Evidence |
| --- | ---: | ---: | --- |
| `npm run typecheck` | 0 | 0 | App, Worker and tooling configurations |
| `npm run lint` | 0 | 0 | ESLint with zero allowed warnings |
| `npm test` | 0 | 0 | 102 baseline across six files and 290 final across eight files |
| `npm run build` | 0 | 0 | Strict typecheck and Vite build |
| `npm run test:runtime` | 0 | 0 | 11 synthetic Wrangler sessions plus synthetic private probe, migrations, rollback, restart and SIGKILL |
| `git diff --check` | 0 | 0 | Tracked diff clean, with separate new-file whitespace check |

Expanded JSON assertions preserve all 102 baseline cases including the 84 historical and 18 Phase 02A cases. Added 188 synthetic cases. The first targeted red run failed because the interpreter module did not exist. Intermediate privacy, semantics and lint failures were corrected and retested. Node 24.13.0 and npm 11.6.2 were used against the existing lockfile. Online free npm audit returned zero reported advisories. There were no changed dependencies, private datasets, model weights, hosted inference requests, live TMS operations, consumed live authorization grants or additional expenditure. No publication, deployment or commit occurred.

Modified `README.md`, `docs/ai-usage.md`, `docs/requirements-traceability.md`, and `docs/verification.md`. Added `docs/phase-02b-review.md`, `docs/phase-02c-handoff.md`, `tests/unit/semantic.test.ts`, `tests/unit/semantic-evaluation.test.ts`, and five files under `worker/ai/` listed above. Everything is local and unstaged. The authoritative specification and prior verification records are preserved.

## Acceptance matrix

| ID | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| B01 | Approved Phase 02A checkpoint | PASS | Clean approved HEAD and parent, remote main verified, accepted archive hash matched |
| B02 | Authoritative v2 preserved | PASS | Matching SHA-256 before and after |
| B03 | Migration ancestry | PASS | All four reachability checks and populated migration runtime |
| B04 | Installed skills applied | PASS | Exact local path and contributions recorded above |
| B05 | Minimal typed input | PASS | Strict bounded Zod context plus invalid input/context test |
| B06 | Strict versioned output | PASS | Version-one schema and validation fixtures |
| B07 | Supported intents represented | PASS | `intents` schema and seed/adversarial fixtures |
| B08 | Language and script separate | PASS | Seven explicit language/script pair checks |
| B09 | English path | PASS | 10/10 seeded local labels, English synthetic adapter contract |
| B10 | Hindi path | PASS | 10/10 seeded local labels, Devanagari synthetic adapter contract |
| B11 | Hinglish path | PASS | 10/10 seeded local labels, Latin Hindi-English synthetic adapter contract |
| B12 | Tamil path | PASS | 10/10 seeded local labels, Tamil-script synthetic adapter contract |
| B13 | Romanized handling | PASS | 10/10 Roman Tamil seeds, Roman Hindi language pair and scoped date checks |
| B14 | Conflict and ambiguity | PASS | Adversarial mixed topics, rejection of wrong family and negation |
| B15 | Confirmation polarity | PASS | Scoped question, out-of-scope time, negative and interrogative tests |
| B16 | STOP and refusal distinct | PASS | Local intent rules, 50 seeds and adverse quotation/negation checks |
| B17 | Separate contact channels | PASS | No-call, no-message and messages-only scenarios |
| B18 | Not-ordered lacks RTO authority | PASS | Separate intent, forbidden authority keys and no dispatch dependency |
| B19 | Payment interest lacks mutation authority | PASS | Separate typed interest, exact cross-topic check, no dispatch dependency |
| B20 | Sensitive-data masking | PASS | 14 capturing scenarios and three multiword credential regressions |
| B21 | Map local/trusted | PASS | Captured payload shows IDs/kinds only and originals in local result |
| B22 | Fabricated references rejected | PASS | Forgery, unknown ID and prior-input reference tests |
| B23 | Uncertain privacy skips model | PASS | Unsafe text, all-common-word address suffix and address context zero-call tests |
| B24 | Capturing model boundary | PASS | Captured adapter requests and sanitized example artifact |
| B25 | Privacy-safe diagnostics | PASS | Provider exception/cancellation sentinel exclusion and enum-only metadata |
| B26 | IST deterministic date | PASS | `deliveryDate`, year/month and midnight fixtures |
| B27 | Date window | PASS | Past, +3, outside-window checks |
| B28 | Sunday excluded | PASS | Exact Sunday receives rejection status |
| B29 | Slot validation | PASS | Three canonical values, unsupported night/after-9 and multi-slot tests |
| B30 | Ambiguous date expressions | PASS | Unscoped kal/parso and conflicting date tests |
| B31 | Injectable model adapter | PASS | `ModelAdapter` interface and synthetic capture/repair tests |
| B32 | Disabled and missing states | PASS | Explicit disabled, unavailable and provider quota cases |
| B33 | Versioned prompt | PASS | `relay.semantic.v1` captured request evidence |
| B34 | Customer untrusted | PASS | Projected grammar frames, adversarial input and strict Zod enum context |
| B35 | Strict response validation | PASS | 14 rejection classes, duplicate keys and grounding |
| B36 | Unknown fields rejected | PASS | Schema and explicit forbidden-key tests |
| B37 | One bounded repair | PASS | Invalid→valid, invalid→invalid and shared deadline assertions |
| B38 | Timeout and cancellation | PASS | Ignored signal, caller abort, pre-abort and repair-budget tests |
| B39 | Conservative fallback | PASS | Explicit structured options, corrections and malformed/unsupported results |
| B40 | No mutation authority | PASS | No route/dependency changes, architecture and authority-key tests |
| B41 | Adversarial tests | PASS | 20 injection/negation prompts and independent synthetic retest |
| B42 | Synthetic evaluation reproducible | PASS | Dedicated Vitest evaluation file, expanded inventories and slate rows |
| B43 | Truthful metrics | PASS | 50 seeds, 37 separately labeled paraphrases and synthetic adapter outcomes reported independently |
| B44 | 102 earlier tests represented | PASS | Expanded baseline/final name comparison, zero missing |
| B45 | New interpreter tests | PASS | 188 new passing tests |
| B46 | Six regression commands | PASS | Captured outputs and exit codes above |
| B47 | Historical runtime/migrations | PASS | 11 Wrangler sessions, synthetic probe and rollback |
| B48 | No confirmed remaining P0/P1 | PASS | Independent corrected-source reproductions and final local regressions |
| B49 | No unauthorized inference/TMS | PASS | Internal injection only, intercepted local runtime, zero real operations |
| B50 | Zero additional expenditure | PASS | Existing tools and free read-only advisory check |
| B51 | Phase boundaries | PASS | Interpreter, tests and requested documentation only, no Phase 02C execution |
| B52 | Phase 02C interface/handoff | PASS | Exact input/output, context, safety and deferred dependencies documented |
| E01 | Actual hosted accuracy | NOT EVALUATED | Hosted inference excluded |
| E02 | Actual hosted latency | NOT EVALUATED | Hosted inference excluded |
| E03 | Actual hosted quota | NOT EVALUATED | Hosted inference excluded |
| E04 | Native sandbox connectivity | NOT EVALUATED | No live TMS |
| E05 | Deployed Worker connectivity | NOT EVALUATED | No deployment |
| E06 | Private pilot outcome accuracy | NOT EVALUATED | Synthetic cases only |
| E07 | Fluent-speaker language review | NOT EVALUATED | Native-script and romanized tests are synthetic |
| E08 | Branch coverage | NOT EVALUATED | Coverage instrumentation not run |
| E09 | Comprehensive distribution/license compliance | PARTIAL | Prior metadata and current advisory evidence, comprehensive distribution review still open |

Totals are **52 PASS, 0 FAIL, 1 PARTIAL, 8 NOT EVALUATED and 0 NOT APPLICABLE**. The E-series records separate non-mandatory evaluations.

## Owner review boundary

Phase 02C is conditionally ready. The owner must review/approve the checkpoint and any subsequent phase or model/provider access. Later decisions include hosted model comparison and allowable integration, fluent-speaker review, scorer behavior on ambiguous or pending outcomes and actual native/connectivity verification. A reasonable future commit message is `feat: implement privacy-safe multilingual semantic interpreter`. Leave Phase 02B changes local for review.

## Owner acceptance and targeted AI utility addendum

The owner accepts Phase 02B as a verified privacy-safe semantic interpreter foundation. The targeted replay of 37 novel synthetic paraphrases returned 20 local interpretations and 17 privacy-gated fallbacks. One fallback correctly matched clarification, leaving 16 structurally unreachable intent misses. An enabled synthetic adapter received zero invocations. The measured intent match and architectural upper bound were both 21/37. Date expression and slot matches and upper bounds were each 9/13. These are synthetic architectural bounds. Actual hosted model accuracy remains **NOT EVALUATED**.

**P2 deferred capability limitation.** The fixed privacy frames establish the topic before invocation, and grounding restricts the adapter to locally established scheduling evidence. A hosted model connected to the current path would leave the slate's reachability unchanged. The limitation remains open and must be addressed before final AI integration acceptance. The owner approved Phase 02C after verification of the local checkpoint, with deterministic clarification and escalation for uncertain turns. See [the December 24 model-integration gate](phase-02c-handoff.md#deferred-december-24-model-integration-gate).
