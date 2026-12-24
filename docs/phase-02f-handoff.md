# RELAY Phase 02F handoff

Phase 02E adds the local synthetic customer channel over the existing deterministic recovery engine. The [Phase 02E review](phase-02e-review.md) records the accepted starting checkpoint, actual evidence and readiness. Phase 02F requires separate owner authorization.

## Launch and demonstrate

```bash
npm run build
npm run test:runtime -- --customer-demo schedule
```

This opens the built frontend in an isolated Chrome window and starts a loopback Wrangler fixture with a temporary profile, generated local keys and synthetic SQLite state. Press Ctrl+C to end the session and clean up. Set `RELAY_CHROME_PATH` if Chrome is installed at a different path. Run again with `address`, `payment`, `refusal`, `voice`, `observed-only` or `no-effect-uncertain` to reset into a different synthetic scenario. The labels in the header identify the synthetic scope. No tenant key or authorization token is entered in the browser.

- For scheduling, pick a date and slot, refresh the exact confirmation, then confirm. Use Change details to discard the old confirmation and choose a fresh one.
- For address, submit the four labeled fields with PIN `000000` to see serviceability failure. Correct it to the synthetic serviceable PIN `456123`, review the exact address and confirm.
- For payment, select prepaid and confirm. Check the separately verified payment mode and unconfirmed payment. For refusal, use Contact preferences, Refuse this parcel and the dedicated confirmation.
- In Contact preferences, grant and revoke voice permission. Stop all contact uses the shared suppression path. The preference dialog gives access to both actions independently.
- The observed and uncertain scenarios use the actual command status lifecycle, including independent synthetic read-back. For interruption, stale references, takeover and forced pending states use the focused verification commands.

```bash
npm run test:runtime -- --customer-only
RELAY_BROWSER_EVIDENCE=/tmp/relay-customer-screens npm run test:runtime -- --browser-only
```

## Interfaces and release gates

The customer adapter binds a purpose-separated HttpOnly session to the exact tenant, shipment and recovery conversation. The browser supplies a non-authorizing scope marker with POSTs. The evaluator remains default disabled with its official two POST hooks and separate bearer handle. Customer session bootstrap exists only in the dedicated fixture. Operator takeover remains on the coordinator behind operator authority.

The shared path is `startRecovery(awb, locale?)`, `processRecoveryTurn({id,messageId,expectedRevision,replyTo?,input})` and `getRecovery(id)`. The customer uses a narrow internal projection of the same persisted messages, workflow and journal status. SQLite remains at schema v6. Existing provider admission, fresh eligibility, journal fencing, read-back and settlement are reused. STOP, voice suppression, takeover, rate limits, the seven-minute window and one two-minute logical reminder remain enforced server-side.

Before production use, obtain approval for the invitation and identity proof mechanism, session revocation and retention, production admission limits, deployment and monitoring. Verify the approved native sandbox guard, exact authorized operation and scope, connectivity, read-back attribution and absence of sensitive logging before any live operation. Real outreach, voice calls, deployment, organizer evaluator execution and paid services require separate approval. No customer channel integration with WhatsApp or any external messaging platform exists.

The official evaluator's pending-response scoring, replacement confirmation codes, empty suppression replies, timeouts and organizer compatibility remain unevaluated. Preserve textual distinctions between queued, cancelled before dispatch, observed without attribution, uncertain and verified. Keep C28 and C58 PARTIAL. The provider contract does not establish a supported payment-link field. Prepaid mode verification does not establish payment completion.

Repeated-NDR admission remains Phase 02F work. The open Phase 02B P2 limitation remains a gate for the scheduled December 24 model integration. Use fresh independent labels, model reachability, deterministic baseline comparison and measured incremental semantic utility. Preserve privacy, negation, contrast, corrections and safe grounded alternatives. Actual hosted accuracy, latency and quota remain unevaluated.

The historical one-millisecond cutoff assertion now uses a controlled clock in the local test fixture. The production comparator and journal preflight and final-egress checks are unchanged. See the review for exact boundary repetitions and the limits of the original timing record.
