# RELAY Phase 02E review

## Starting checkpoint

Branch `main`, HEAD `950f25e07b5a30d7f2a869ea613cd19de9356117`, parent `fdee9cea2b930c284ab3721e3892936ac3d7668a`. The entry working tree was clean. The four required migration ancestors were reachable. The authoritative v2 digest is `6a8e57bdec38b6287788b12dbb212c2de7950f5d895dd12a37a7fda025d4f2fd`. Accepted Phase 02D, 02C and 02C.1 audit digests were checked against the owner record. Schema stays at v6 and package manifests are unchanged.

## Timing reliability

The saved Phase 02D first run failed at `Assertion failed: case cutoff before`. That fixture set a deadline at `Date.now() + 1` before an SQLite update and the reads needed by `updateWorkflow`. The exact elapsed time and observed timestamps from that run were not recorded. An independent in-memory SQLite reproduction of the old sequence observed 14 of 10,000 iterations reach the inclusive cutoff. The remaining 9,986 were before it. This establishes the timing mechanism in the assertion.

The fixture now repeats the same local transition at relative offsets −1, 0 and +1 ms, 24 repetitions each, using a fixed captured clock. Before the deadline the transition applies. At and after it the transition fails. Production defaults to `Date.now`; the journal's independent preflight and final check after rate reservation still use the actual wall clock. Historical runtime checks cover admission before cutoff, expiration while queued and zero late POSTs. The prior failure does not contain evidence of a late dispatch.

## Architecture and authorization

The React/Vite shell uses same-origin requests to a separate customer adapter. Trusted cookie claims route to the existing SQLite tenant coordinator. The coordinator checks purpose, identity, exact shipment, conversation, stored session nonce and expiry. The customer projection reuses deterministic interpretation, orchestration, protected proposal presentation and journal state. All decisions to issue a provider mutation remain server-side. The evaluator and operator retain their existing interfaces and authority.

The customer and evaluator switches default to false. Synthetic bootstrap exists in the fixture entry point only, requires loopback and an ephemeral test bearer, and rejects native fixture execution and enabled live mutations. It only accepts fixed synthetic prefixes and tenant slots. The browser receives the encrypted Secure, HttpOnly, SameSite Strict cookie. The pairing marker on each POST is random, carries no authority and cannot route a request. A new cookie in another tab cannot redirect an old tab's STOP or confirmation. A scope change clears the old UI. 401 clears the transcript, draft and pending retry state.

Exact server binding, a 2-second bounded JSON reader, origin matching, no-store, no-referrer and strict parsed bodies limit trusted input. A stolen valid cookie can access its single scoped conversation until expiry or trusted invalidation. Production invitation, identity verification, revocation policy, abuse/admission limits and retention need separate approval. Generated fixture capabilities do not establish real customer identity.

## Customer API

| Method and route | Request | Successful response |
| --- | --- | --- |
| GET `/api/customer/v1/conversation` | HttpOnly customer cookie | Version 1 projection |
| POST `/api/customer/v1/turn` | `{messageId,expectedRevision,replyTo?,input}` | Updated version 1 projection |
| POST `/api/customer/v1/ack` | `{ids}`, up to 32 opaque logical IDs | `{acknowledged:true}` |
| POST `/api/customer/v1/locale` | `{locale}` using en, hi, hinglish or ta | Updated version 1 projection |

POST requires a matching HTTP Origin, the cookie, `X-Relay-Conversation` from the current projection and JSON with no unknown fields. A turn takes a UUID, a nonnegative revision and one typed input. Text is bounded to 1,024 characters. Structured kinds are choice, date, slot and address. The shared choice allowlist exposes reschedule, address, prepaid, refuse, confirm, reject, help, no_contact, no_calls and allow_voice_call. Confirm and reject require an exact active `replyTo` UUID. A bare affirmative in the plain composer carries no implicit proposal reference. Slot values are morning, afternoon and evening. Address fields are line1, landmark, city and six-digit pincode.

The projection returns `ok, version, scope, shipment, locale, revision, deadline, now, reason, status, contact, voice, owned, readOnly, command, proposal, draft, pinStatus, paymentMode, dates, messages`. Shipment is masked to its final four characters. Command supplies action and status. Active proposal supplies ID, kind and expiration. The draft supplies only date, slot and action. Entries carry a stable opaque ID, direction, timestamp and either customer input and delivery state or localized text, acknowledgment and any currently actionable proposal ID. Protected exact addresses are rendered only at their active confirmation. Runtime credentials, provider responses, internal workflow revisions and journal evidence are absent. Disabled routes return 404, unauthorized scope 401, origin mismatch 403, invalid input 400, conflicts and stale state 409, and availability failures 503.

## Identity and delivery

The client assigns a UUID before sending and retains the complete request only in memory for explicit retry. Session storage preserves the opaque pending UUID through reload. The coordinator verifies a keyed canonical request fingerprint scoped to the conversation, revision and proposal, and reserves identity before interpretation. Accepted repeats retrieve the current durable projection. Changed payload conflicts. An interrupted reservation is never replayed as a new action. Confirmed commands continue through the existing journal with their original identity and idempotency.

Agent messages map existing logical IDs to durable opaque IDs. Acknowledgment records browser receipt and is idempotent. It neither records human reading nor affects provider status. A customer checkmark represents durable server acceptance. STOP and takeover suppress new automated messages and invalidate proposal controls. The channel preserves safe acknowledged opening history where available and leaves the admitted command outcome visible as local state. Refresh uses the original seven-minute deadline. The shared scheduler owns the two-minute reminder and internal no-reply escalation.

## Design, accessibility and resilience

RELAY uses an original emerald, ivory and sage palette, an accessible chat transcript, a shipment panel at desktop widths, and a single-column mobile flow. Quick choices open structured date, slot and address cards. Exact confirmation comes from the protected server projection. Native controls and a native preferences dialog support keyboard navigation. The dialog restores trigger focus and field errors have associated labels. Localized UI strings cover English, Hindi, Hinglish and Tamil. New wording awaits fluent-speaker review.

The composer renders customer text as plain React text. The application stores no capability, address, raw history or draft in Web Storage. The interface has no third-party asset dependency. Polling is bounded, skips hidden pages, stops when there is no active workflow or pending command, and reads local application state without reissuing provider reads. Reconnect retrieves current state. Retry is customer-driven and limited to its unchanged revision and exact proposal. The local demo has no offline provider action.

## Supported outcomes and limits

Verified means independently attributed provider read-back. OBSERVED means provider state matched without attribution. Pending and uncertain remain distinct, as does cancelled before dispatch. A verified reattempt does not claim parcel delivery. Prepaid conversion displays payment mode separately from payment completion. C28 and C58 remain owner-accepted PARTIAL, with unsupported links withheld. Voice preferences are recorded only. SUPPRESSED stays absorbing, and global STOP independently prevents outreach. Human ownership and expiry continue to fence actions.

Production identity, external message delivery, native sandbox, deployed connectivity, actual organizer compatibility, private pilot results, fluent-speaker review, formal WCAG compliance, production observability, exact branch coverage and comprehensive license compliance remain **NOT EVALUATED**. The Phase 02B P2 fixed-frame AI limitation and the December 24 incremental utility gate remain open. Hosted model accuracy, latency and quota remain **NOT EVALUATED**. Repeated-NDR remains a Phase 02F concern.

## Skills and independent review

Frontend design and frontend UI engineering guided the in-place original functional interface. Accessibility engineering guided field semantics, focus, announcements and responsive measurements. Browser testing with DevTools guided local Chrome evidence. The independent review used security and hardening guidance. Reproduced issues included mismatched verified styling, hidden command outcomes under protection, stale-session UI, implicit affirmative binding, weak field boundaries and stale retry controls. Changes paired status text with the same state, kept journal outcomes visible, enforced scope on POST, removed implicit composer references and strengthened focus and field contrast. The independent reviewer reproduced and retested the status and stale-scope logic with synthetic React snapshots. Browser evidence separately verifies the actual served application.

## Verification and readiness

Phase 02E is **COMPLETE** for the authorized synthetic implementation. Phase 02F is **CONDITIONALLY READY** for separate owner authorization after review and an approved local checkpoint. The index is empty. Phase 02F has not started.

The same 348 accepted unit tests passed by file and full test identity. All six regression commands passed. The runtime preserved the 17 historical Wrangler sessions and separate private synthetic probe, with two additional customer sessions spanning a forced stop and restart. The historical 35 recovery, 10 consent and evaluator checks passed. The interrupted customer commands recovered with their original IDs and independently verified the exact provider payload with one POST each. One intermediate run received a Wrangler restart response during an overlapping asset build. The full repeat on stable assets passed.

| Synthetic HTTP evidence | Observed |
| --- | --- |
| Scheduling, address, prepaid | One exact POST each and independent attributed read-back. Shipment reads 5, 5 and 4 respectively. |
| Refusal and not-ordered dispute | One RTO POST after explicit confirmation. Zero posts for the dispute. |
| Repeated and conflicting messages | Identical retry recovered one stored response. Changed content and stale revision returned 409. Concurrent correction and confirmation admitted one side, with zero ordinary posts. |
| Global STOP and voice | Pending ordinary command cancelled before dispatch with zero ordinary posts. Voice revocation survived restart and produced no provider POSTs. |
| OBSERVED and uncertain | Distinct journal states with one POST each. |
| Snapshot polling | Four extra snapshots produced zero provider reads. |
| Refresh, takeover and silence | Original proposal and deadline survived reload. Takeover removed actionable state. One logical reminder and read-only no-reply closure. |

Chrome 159.0.8154.113 exercised the served build at eight viewport sizes, including 320-pixel mobile and 844 × 390 landscape. The browser captured 12 synthetic screenshots. It verified visible keyboard focus, the skip link, Escape and focus restoration, associated address errors and labels, native-script wrapping, reduced motion, 200% text enlargement, slow loading, manual reconnect, stale-session rejection and inert chat text. The rendered critique caught mobile header clipping at 200% text size. Wrapping the header groups fixed it. Contrast spot checks on the final field borders measured 3.38:1 and 3.29:1 on the field fills. Native assistive-technology speech was not evaluated.

Vite produced 249.93 kB JavaScript and 10.85 kB CSS before compression, or 78.12 kB and 3.31 kB gzipped. Chrome recorded no external page requests. The free npm advisory check reported zero advisories across the installed dependency graph. No additional dependencies, paid services, hosted inference, live TMS requests, organizer evaluator execution, customer outreach or voice calls were used. The local demo opened in isolated Chrome and terminated cleanly on Ctrl+C.

## Acceptance matrix

| ID | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| E01 | Approved checkpoint verified | PASS | Git, SHA-256 and retained evidence |
| E02 | Authoritative v2 unchanged | PASS | Git, SHA-256 and retained evidence |
| E03 | Migration ancestry preserved | PASS | Git, SHA-256 and retained evidence |
| E04 | Applicable skills used | PASS | Skills and independent findings |
| E05 | Cutoff reliability concern investigated | PASS | Boundary reproduction and 72 exact checks |
| E06 | Existing frontend stack preserved | PASS | Build, dependency manifests and served React UI |
| E07 | Shared orchestrator reused | PASS | Coordinator and shared journal integration |
| E08 | Separate customer authorization | PASS | HTTP authorization suite and scoped browser session |
| E09 | No customer TMS credentials | PASS | HTTP authorization suite and scoped browser session |
| E10 | Exact tenant and shipment binding | PASS | HTTP authorization suite and scoped browser session |
| E11 | Cross-tenant isolation | PASS | HTTP authorization suite and scoped browser session |
| E12 | Evaluator authorization separation | PASS | HTTP authorization suite and scoped browser session |
| E13 | Operator authorization separation | PASS | HTTP authorization suite and scoped browser session |
| E14 | Expired authorization rejected | PASS | HTTP authorization suite and scoped browser session |
| E15 | Tampered authorization rejected | PASS | HTTP authorization suite and scoped browser session |
| E16 | Synthetic bootstrap safely isolated | PASS | HTTP authorization suite and scoped browser session |
| E17 | Stable client message identity | PASS | HTTP stable ID and proposal suite |
| E18 | Duplicate submission safety | PASS | HTTP stable ID and proposal suite |
| E19 | Changed-payload identity rejection | PASS | HTTP stable ID and proposal suite |
| E20 | Exact proposal binding | PASS | HTTP stable ID and proposal suite |
| E21 | Stale confirmation rejection | PASS | HTTP stable ID and proposal suite |
| E22 | Concurrent confirmation safety | PASS | HTTP stable ID and proposal suite |
| E23 | Durable response retrieval | PASS | HTTP stable ID and proposal suite |
| E24 | Logical message deduplication | PASS | HTTP stable ID and proposal suite |
| E25 | Delivery acknowledgment semantics | PASS | HTTP stable ID and proposal suite |
| E26 | Refresh continuity | PASS | Customer restart suite and browser reload |
| E27 | Restart continuity | PASS | Customer restart suite and browser reload |
| E28 | Original deadline preserved | PASS | HTTP stable ID and proposal suite |
| E29 | Coherent RELAY design system | PASS | Rendered Chrome screenshot review |
| E30 | Mobile-first layout | PASS | Rendered Chrome screenshot review |
| E31 | Responsive desktop layout | PASS | Rendered Chrome screenshot review |
| E32 | Functional chat composer | PASS | Chrome input, address, status and recovery scenarios |
| E33 | Actual message rendering | PASS | Chrome input, address, status and recovery scenarios |
| E34 | Loading and error states | PASS | Chrome input, address, status and recovery scenarios |
| E35 | Delivery date selection | PASS | HTTP date and slot workflow with canonical payload |
| E36 | Sunday and date-window validation | PASS | HTTP date and slot workflow with canonical payload |
| E37 | Documented slot selection | PASS | HTTP date and slot workflow with canonical payload |
| E38 | Exact confirmation card | PASS | Chrome input, address, status and recovery scenarios |
| E39 | Correction interaction | PASS | Chrome input, address, status and recovery scenarios |
| E40 | Structured address collection | PASS | Chrome input, address, status and recovery scenarios |
| E41 | PIN validation and serviceability | PASS | Distinct client, PIN serviceability and unknown responses |
| E42 | Exact address confirmation | PASS | Chrome input, address, status and recovery scenarios |
| E43 | Prepaid conversion | PASS | Chrome input, address, status and recovery scenarios |
| E44 | Unsupported payment link withheld | PASS | Canonical provider transport and independent read-back |
| E45 | No false payment completion | PASS | Chrome input, address, status and recovery scenarios |
| E46 | Confirmed parcel refusal | PASS | Canonical provider transport and independent read-back |
| E47 | Not-ordered distinction | PASS | Canonical provider transport and independent read-back |
| E48 | Global STOP | PASS | Chrome input, address, status and recovery scenarios |
| E49 | Voice permission | PASS | Chrome input, address, status and recovery scenarios |
| E50 | Durable voice revocation | PASS | Canonical provider transport and independent read-back |
| E51 | No actual voice calls | PASS | Coordinator and shared journal integration |
| E52 | Human ownership preserved | PASS | Chrome input, address, status and recovery scenarios |
| E53 | Reminder semantics preserved | PASS | Coordinator and shared journal integration |
| E54 | Pending status truthful | PASS | Chrome input, address, status and recovery scenarios |
| E55 | VERIFIED status truthful | PASS | Chrome input, address, status and recovery scenarios |
| E56 | OBSERVED remains distinct | PASS | Canonical provider transport and independent read-back |
| E57 | Uncertain outcome truthful | PASS | Canonical provider transport and independent read-back |
| E58 | No fake delivery-success claims | PASS | Coordinator and shared journal integration |
| E59 | English presentation | PASS | Chrome locale selection and native-script rendering |
| E60 | Hindi presentation | PASS | Chrome locale selection and native-script rendering |
| E61 | Hinglish presentation | PASS | Chrome locale selection and native-script rendering |
| E62 | Tamil presentation | PASS | Chrome locale selection and native-script rendering |
| E63 | Native-script layout | PASS | Rendered Chrome screenshot review |
| E64 | Keyboard accessibility | PASS | Keyboard, accessibility tree, reduced motion and contrast |
| E65 | Accessible labels and errors | PASS | Keyboard, accessibility tree, reduced motion and contrast |
| E66 | Contrast and focus review | PASS | Keyboard, accessibility tree, reduced motion and contrast |
| E67 | Reduced-motion support | PASS | Keyboard, accessibility tree, reduced motion and contrast |
| E68 | Small-screen overflow checks | PASS | Rendered Chrome screenshot review |
| E69 | Safe text rendering | PASS | Browser inert text and provider read-count control |
| E70 | Sensitive browser-storage protection | PASS | HTTP authorization suite and scoped browser session |
| E71 | Bounded application polling | PASS | Browser inert text and provider read-count control |
| E72 | Network failure and retry handling | PASS | Chrome input, address, status and recovery scenarios |
| E73 | Actual synthetic HTTP integration | PASS | Canonical provider transport and independent read-back |
| E74 | Actual browser verification | PASS | Rendered Chrome screenshot review |
| E75 | Visual screenshot review | PASS | Rendered Chrome screenshot review |
| E76 | Provider request-count evidence | PASS | Canonical provider transport and independent read-back |
| E77 | All 348 baseline tests preserved | PASS | Suite identity comparison and regression output |
| E78 | All new tests passing | PASS | Suite identity comparison and regression output |
| E79 | All six regression checks passing | PASS | Suite identity comparison and regression output |
| E80 | Historical runtime checks passing | PASS | Suite identity comparison and regression output |
| E81 | Migration verification if applicable | NOT APPLICABLE | Historical migration and rollback; no new migration |
| E82 | No confirmed remaining P0/P1 | PASS | Skills and independent findings |
| E83 | Zero additional expenditure | PASS | Git, SHA-256 and retained evidence |
| E84 | No unauthorized live operations | PASS | Git, SHA-256 and retained evidence |
| E85 | Existing deferred limitations preserved | PASS | Retained limits and release gates |
| E86 | Phase boundaries preserved | PASS | Git, SHA-256 and retained evidence |
| E87 | Phase 02F handoff complete | PASS | Phase 02F handoff and verified local demo workflow |

86 PASS · 0 PARTIAL · 0 FAIL · 0 NOT EVALUATED · 1 NOT APPLICABLE
