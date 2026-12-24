# RELAY

RELAY is a consent-aware delivery recovery project for the AccioJob India AI Open, Round 2, Forward Deployed Engineer track (Build). A transport management system (TMS) records failed delivery attempts as non-delivery reports (NDRs). RELAY's goal is to turn those reports into customer-confirmed recovery actions and give operators evidence that the TMS recorded the intended change.

The Day 01 foundation contains a React/Vite landing page, a Hono Worker, tenant-scoped SQLite Durable Objects, encrypted credential storage, durable jobs, a typed TMS client and a deterministic command journal. Controlled sandbox verification demonstrated one authorized reattempt and one separately approved same-key replay with independent read-back. Phase 02A adds the integration foundation for later Day 02 product functionality.

## Local setup

Use Node.js 24.13.0 or newer within the Node 24 LTS major, npm 11.6.2 or newer within npm 11, and Git. Run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open the loopback URL printed by Vite for frontend development. To serve the production frontend and the API together in the local Worker, run:

```sh
npm run build
npm run dev:worker
```

Use the loopback URL printed by Wrangler. The public landing page and health handler require no account or secret values. End development sessions with Ctrl-C. The local Worker uses `.wrangler/state` by default. Use `npm run dev:worker -- --persist-to <local-directory>` to select an isolated state directory. A clean restart using the same directory preserves Durable Object storage.

| Script | Purpose |
| --- | --- |
| `npm run dev` | Start Vite for frontend development. |
| `npm run typecheck` | Check frontend, Worker, and tooling and test TypeScript. |
| `npm run lint` | Check project sources with ESLint. |
| `npm test` | Run the Vitest suite once. |
| `npm run build` | Type-check and produce a frontend build in `dist/`. |
| `npm run dev:worker` | Start Wrangler locally on `127.0.0.1` and serve the built frontend and API. |
| `npm run test:runtime` | Exercise actual local Wrangler SQLite Durable Objects, restart, and alarms using synthetic data. Run `npm run build` first. |

## Health contract

The Worker handler returns HTTP 200 and the following JSON for `GET /api/health`.

```json
{"status":"ok","service":"relay","phase":"01A"}
```

The health contract retains the Phase 01A response, which indicates that the HTTP handler is responding. The Phase 01C runtime suite independently verifies the SQLite binding, tenant isolation, persistence, and alarms. The current suite uses loopback Wrangler sessions, historical schema upgrades, native-path fetch interception and a synthetic probe, a private temporary state directory, and generated synthetic test bindings. It closes the sessions and removes the temporary state afterward. The normal Worker exposes no test routes.

The default Worker exposes the health route and static frontend. Customer chat, hosted AI, operations console and deployment remain planned. Live sandbox evidence is limited to the controlled Phase 01F probe. Ordinary live mutation transport remains disabled.

## Private reference material

Keep the official pilot pack, raw customer data, and credentials outside the repository. Use synthetic data in tests. The owner-supplied execution specification is a local reference and is ignored at its original path. The blank [.env.example](.env.example) lists server-side names. Tenant identity and encryption require separate 32-byte keys encoded as 64 hex characters when tenant routing is used. Keep values in ignored local Worker configuration or managed Worker secrets. The runtime suite generates its own temporary synthetic settings.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the technical baseline and [docs/verification.md](docs/verification.md) for the checks performed.


## Phase 01D server-only TMS reads

The tenant coordinator provides typed NDR page and bounded scan, shipment, and PIN lookups to trusted Worker code. There is no public TMS route. The internal client requires a tenant-bound encrypted credential and targets only the documented HTTPS sandbox origin. Phase 01D used synthetic responses exclusively.

The coordinator shares a durable rolling 60-second request budget across calls for the same key. The default is 27 reservations per minute. Set the server-only `TMS_REQUESTS_PER_MINUTE` to an integer from 1 to 30 when a different cap is required. Capacity or provider cooldown can defer an operation with a safe retry timestamp. Read attempts are capped at three with a two-second per-attempt and six-second overall budget. Mutation builders produce serialized requests. The command journal authorizes dispatch through its configured transport and per-request egress fence.

Run `npm run build` before `npm run test:runtime`. The runtime harness materializes the prior v1 Worker from local checkpoint `82a28c7`, creates synthetic v1 state and upgrades that state in place. A checkout must include that checkpoint for the migration test. See [TMS contracts](docs/tms-contract.md) and [verification](docs/verification.md#phase-01d-verification).

## Phase 01E synthetic command verification

Run `npm run build` followed by `npm run test:runtime` in a full-history checkout containing the Phase 01C and 01D checkpoint ancestors. The Wrangler harness exercises the deterministic authorization, SQLite journal, STOP and takeover, and independent reconciliation against an injected synthetic provider. The default Worker does not dispatch mutations. See [command lifecycle and migration fixtures](docs/command-lifecycle.md).

### Phase 01F sandbox verification

The controlled local probe exercised real TMS authentication, one authorized reattempt, independent appointment read-back and one separately approved same-key replay. The appointment and timeline remained unchanged after replay. RELAY recorded the intended appointment as observed because TMS returned no attributable receipt. [Phase 01F evidence and limits](docs/phase-01f-review.md)

## Foundation limits and configuration

The committed [.env.example](.env.example) contains variable names with blank values. Tenant routing uses server-only `TENANT_IDENTITY_KEY` and `TENANT_ENCRYPTION_KEY` with distinct 32-byte hex keys, plus `TMS_BASE_URL` and optional `TMS_REQUESTS_PER_MINUTE`. The other example settings reserve later feature configuration. Health and landing tests generate their own synthetic settings.

Run the synthetic runtime suite on macOS, Linux or WSL with the complete Git ancestry. It reads historical migration fixtures using Git objects and uses POSIX process groups for crash checks. The private live-probe script requires separately authorized credentials and operation grants. The normal regression suite injects synthetic providers.

Matching provider state is recorded as OBSERVED when command attribution is unavailable. Real native sandbox and deployed connectivity, other live TMS actions, current source-level branch coverage and comprehensive distribution compliance remain verification work. [Day 01 audit](docs/phase-01g-review.md) records remaining integration findings and [Day 02 handoff](docs/day-02-handoff.md) describes the next boundaries.

## Phase 02A integration foundation

The ordinary coordinator can use native HTTPS fetch when `TMS_MUTATIONS_ENABLED=true` and the configured origin matches the official endpoint. The default is disabled. Do not enable live mutations without separate owner approval. The fixture intercepts the native-path fetch using synthetic provider responses. It does not establish real TLS or sandbox connectivity.

Schema v5 retains the original journal and adds a shipment admission deadline, a separate bounded reconciliation cutoff and audited operator resolution. OBSERVED remains historical unattributed evidence. A signed, tenant-scoped internal operator grant can acknowledge it and retain the lock, or explicitly release the lock after a current independent review. `OPS_RESOLUTION_KEY` is a distinct server-side 32-byte signing secret. No resolution route is public. STOP, takeover, the seven-minute cutoff and fresh confirmation continue to gate ordinary mutations.

See [Phase 02A review](docs/phase-02a-review.md) and [Phase 02B handoff](docs/phase-02b-handoff.md) for measured evidence and limitations.

## Phase 02B semantic candidates

The internal interpreter recognizes bounded English, Hindi, Hinglish and Tamil patterns, validates dates and slots in IST, and returns a typed candidate or a structured request for clarification. An optional adapter receives fixed semantic phrases plus enum context and current-turn placeholder IDs. The default path is local. Hosted inference, model quality and native deployed connectivity are unevaluated. The [Phase 02B review](docs/phase-02b-review.md) reports synthetic results and the [Phase 02C handoff](docs/phase-02c-handoff.md) defines the internal interface.

## Phase 02C conversation orchestration

A shared internal tenant Durable Object interface coordinates reason-specific recovery, exact confirmation, STOP, reminders, human takeover and truthful command outcomes. English, Hindi, Hinglish and Tamil responses come from local templates. The [Phase 02C review](docs/phase-02c-review.md) records the synthetic evidence and remaining gates. The [Phase 02D handoff](docs/phase-02d-handoff.md) specifies the server-only interface and registered evaluator shapes.

## Phase 02D evaluator

The registered evaluator endpoints use the shared conversation orchestrator. The checked-in configuration sets `EVAL_ENABLED=false`. Only a trusted exact `EVAL_ENABLED=true`, valid existing tenant identity and encryption configuration, and the appropriate separately controlled TMS transport can activate the complete flow. Local tests intercept the provider boundary. The [Phase 02D review](docs/phase-02d-review.md) records the exact JSON shapes and safeguards.

### Synthetic customer workspace

Run `npm run build`, then `npm run test:runtime -- --customer-demo schedule` to open an isolated local Chrome demo. The loopback fixture creates a synthetic session and shuts down with Ctrl+C. See the [customer-channel review](docs/phase-02e-review.md) and [launch and scenario guide](docs/phase-02f-handoff.md#launch-and-demonstrate).
