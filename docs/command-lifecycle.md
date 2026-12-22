# Phase 01E command lifecycle

## Trust and workflow

The Hono Worker still has no public TMS mutation or authorization route. Trusted orchestration binds a tenant and conversation before calling the coordinator. A model output may later supply an action candidate. Confirmation, opt-out, and takeover require separately recognized internal events. The synthetic Worker injects an in-process provider function at construction. The normal Worker supplies no mutation transport.

| Source | Trigger and guard | Destination |
| --- | --- | --- |
| NEW | Start an eligible case, contact a permitted customer, or escalate | COLLECTING, CONTACTED, or NEEDS_HUMAN |
| CONTACTED | Collect details, close on no reply or abuse, or escalate | COLLECTING, CLOSED_NO_REPLY, CLOSED_ABUSE, or NEEDS_HUMAN |
| COLLECTING | Create a validated proposal, close on no reply or abuse, or escalate | AWAITING_CONFIRMATION, CLOSED_NO_REPLY, CLOSED_ABUSE, or NEEDS_HUMAN |
| AWAITING_CONFIRMATION | Supersede or abandon the proposal, close, escalate, or accept an exact confirmation | AWAITING_CONFIRMATION with a new revision, COLLECTING, CLOSED_NO_REPLY, CLOSED_ABUSE, NEEDS_HUMAN, or COMMITTING |
| COMMITTING | Dispatch result is unverified or uncertain | WRITE_UNCERTAIN |
| COMMITTING or WRITE_UNCERTAIN | Independent attribution, observation without attribution, or exhausted recovery | VERIFIED_RESOLVED or NEEDS_HUMAN |
| Existing case | Versioned human takeover | HUMAN_OWNED |

The generic transition RPC permits only the safe conversation edges from the first four states. Journal outcomes and takeover are separate transitions. There is no automatic hand-back or reopening of terminal cases. The shipment contact flag is independent of workflow, appointment, and voice consent.

A proposal is an immutable encrypted envelope. It records normalized request bytes, server-read shipment eligibility and freshness, and positive serviceability bound to an exact PIN where required. Persisted metadata binds it to the conversation, AWB, revision, time and proposal ID. A confirmation must match those identifiers and the tenant. RTO additionally needs the trusted explicit parcel-refusal event. Proposals and their evidence expire after five minutes. Supersession and takeover invalidate active proposals. The dispatch path also requires fresh independent shipment evidence and revalidates the business date and ownership.

STOP atomically suppresses contact and records a durable opt-out intent. It advances version fences, invalidates shipment proposals and cancels undispatched ordinary commands. It does not change the appointment or voice consent, and does not issue an RTO. The opt-out command has a stable shipment-wide identity and is allowed despite contact suppression. Its dispatch still requires an authenticated GET confirming the AWB. Its synchronization is independent of the ordinary-command lock and does not change appointment state. A POST already in flight remains eligible for read-only reconciliation after STOP or takeover, even if replay had been approved. A STOP-cancelled case leaves COMMITTING. A later verified result can update the workflow after the single version advance from STOP, while HUMAN_OWNED stays fenced.

## Durable journal

Schema v3 adds `action_proposals`, `mutation_commands`, `optout_intents`, `tms_ndr_identity` and `tms_quarantine`. Proposals have one active row per conversation and unique revisions. Commands have a unique logical ID and proposal reference. The ordinary AWB partial unique index prevents concurrent unresolved ordinary commands for a shipment. Observed-but-unattributed and escalated ordinary operations retain that lock for human review. The due-time index feeds the existing object alarm. NDR identity conflicts are surfaced and quarantine implicated AWBs before ordinary admission and dispatch.

The command journal encrypts method, target, content type, exact body, UUID idempotency key and authorization data together with tenant and command ID as authenticated context. Admission consumes the proposal and records the command and audit event in one synchronous transaction. The logical ID is tied to the proposal, or to the shipment's opt-out intent. Duplicate scoped confirmation returns the existing command. A later valid proposal can use the same exact body and still receive a different logical ID and key. The same bytes and key are reused on replay.

| Source | Trigger and checks | Destination | Side effect or failure |
| --- | --- | --- | --- |
| Active proposal or durable opt-out intent | Eligibility, scope, freshness, conflict check and atomic admission | READY | Encrypted journal and audit event only |
| READY | Final version, consent, date, integrity, freshness and capacity gate | DISPATCHING | Persist intent and reserve rate, then make one injected POST without an intervening await |
| READY | Capacity or provider cooldown denies admission | READY with future wake time | No POST; retry the local attempt after deferral |
| READY | Invalid authorization before first dispatch | CANCELLED_BEFORE_DISPATCH | No POST |
| DISPATCHING | HTTP 2xx | RESPONSE_UNVERIFIED | Discard response body and schedule independent GET |
| DISPATCHING | Timeout, network failure, redirect, ambiguous 4xx/5xx, or recovered lease | WRITE_UNCERTAIN | Retain the exact request. Reconcile before considering replay |
| RESPONSE_UNVERIFIED or WRITE_UNCERTAIN | Fresh GET matches exact effect and includes a new recognized keyed receipt | VERIFIED | No further POST |
| RESPONSE_UNVERIFIED or WRITE_UNCERTAIN | Matching state without reliable attribution, or state already matched before dispatch | OBSERVED | Record the distinction and retain the ordinary lock |
| RESPONSE_UNVERIFIED or WRITE_UNCERTAIN | GET unavailable or no usable effect observed | WRITE_UNCERTAIN, then NEEDS_HUMAN after three checks | No automatic POST |
| RESPONSE_UNVERIFIED or WRITE_UNCERTAIN | Conflicting verified AWB or appointment evidence | NEEDS_HUMAN | No automatic POST |
| WRITE_UNCERTAIN or NEEDS_HUMAN | Explicit synthetic replay authorization after absence evidence; authorization still current; exactly one prior attempt | READY for exact replay | Same ID, path, bytes and key. No replay of a verified command |

Timed claims use a 15-second lease and durable fence. Results require the same fence and an unexpired lease. An interrupted dispatch is uncertain even if its process stopped before writing to the network. The alarm reserves a recovery wake before doing asynchronous work and shares the existing synthetic-job scheduler. It never holds a concurrency block across network traffic. Rate reservation and intent are synchronous. A delayed or backward-clock reservation cannot trigger fetch.

## Verification evidence

| Operation | Request and fresh pre-dispatch check | Independent GET predicate |
| --- | --- | --- |
| Reattempt | Exact date, slot and note, recognized NDR, contact permitted, valid IST date within three days and not Sunday | Recognized scheduled state and exact date/slot |
| Address | Exact address and PIN, recognized NDR, fresh positive serviceability for this PIN | All four supported address fields match |
| Prepaid | Exact prepaid authorization, recognized NDR, observed COD payment mode | Prepaid mode is visible. This does not measure funds collected |
| RTO | Exact reason and trusted explicit parcel refusal, recognized NDR | Recognized return status |
| Opt-out | Empty body, local suppression, authenticated ownership of exact AWB | External opt-out flag, plus matching pre-existing appointment when the baseline exposed one |

Attribution additionally requires a recognized keyed receipt with an ID absent from the encrypted baseline. A known ID cannot become new evidence by gaining a key, and conflicting keys on one receipt ID stay unresolved. Re-attempt replay requires explicit null appointment evidence and a fresh pre-dispatch recheck. Missing effect fields cannot establish that a write did not execute. The receipt shape, next-attempt subfields, address read-back, payment-mode field and RTO state in Phase 01E are **synthetic fixtures**. Live provider fields and retention remain unknown. Missing, contradictory, stale or unparsable evidence cannot verify an operation. A matching state without an attributable receipt is recorded as observed. A failed or absent GET does not prove absence of execution. By default, neither live dispatch nor live replay exists. Phase 01F must separately establish real sandbox compatibility with explicit authorization.

## Migration fixtures

The local harness reconstructs v1 and v2 Worker fixtures from the exact approved Git commits `82a28c7e366ecefcfdb90d4d1c9c06404729362a` and `89144f7b3f20847d8dd8c65a7dd401481d31e508`. It opens the same test storage under each version before testing v3. Use a full-history checkout containing those ancestors, or fetch/import those commits from an owner-approved Git bundle. A shallow or source-only copy without those ancestors cannot reproduce the historical migration test. No private data is needed.

## Phase 01F workflow projection and sandbox replay

Schema v4 tracks a durable workflow projection version separately from the immutable command authorization version. An actual projection advances the conversation version and its command cursor in the same transaction. STOP transfers that cursor only from its current owner. Takeover fences further workflow projection and leaves prior dispatches reconcilable. Pure quota deferral keeps the same verification budget. The seven-minute deadline from command admission bounds recovery.

The normal Worker has no live mutation capability. The separately configured local probe permits one journal-admitted reattempt. Its approved replay requires a fresh matching shipment read, the selected original command, and exact request and key. A replay claim is durable and the local bridge independently consumes its one-send grant. The original command remains `OBSERVED` if the provider only supplies matching state. [Phase 01F evidence](phase-01f-review.md)

## Phase 01G audit clarification

The seven-minute recovery deadline is a scheduling/start cutoff. The code checks command age on step entry and bounds future scheduling. Work already in progress can finish within its separate bounded transport budget beyond that cutoff. Wider native transport requires explicit late-completion semantics. OBSERVED and NEEDS_HUMAN retain the ordinary shipment lock for human resolution; Day 02 must establish an audited resolution contract before deliberate re-admission. The normal Worker continues to exclude live mutation capability. [Review and handoff](phase-01g-review.md)
