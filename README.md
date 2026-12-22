# RELAY

RELAY is a consent-aware delivery recovery project for the AccioJob India AI Open, Round 2, Forward Deployed Engineer track (Build). A transport management system (TMS) records failed delivery attempts as non-delivery reports (NDRs). RELAY's goal is to turn those reports into customer-confirmed recovery actions and give operators evidence that the TMS recorded the intended change.

RELAY contains a React and Vite landing page and a Hono Worker. Phase 01C adds a SQLite-backed Durable Object per tenant, credential protection, and durable synthetic jobs. The frontend and Worker share one strict TypeScript repository.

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

The health contract retains the Phase 01A response, which indicates that the HTTP handler is responding. The Phase 01C runtime suite independently verifies the SQLite binding, tenant isolation, persistence, and alarms. It uses three loopback Wrangler sessions, a private temporary state directory, and generated synthetic test bindings. It closes the sessions and removes the temporary state afterward. The normal Worker exposes no test routes.

Live TMS, AI, deployment, and customer and operator workflows remain future work.

## Private reference material

Keep the official pilot pack, raw customer data, and credentials outside the repository. Use synthetic data in tests. The owner-supplied execution specification is a local reference and is ignored at its original path. The blank [.env.example](.env.example) lists server-side names. Tenant identity and encryption require separate 32-byte keys encoded as 64 hex characters when tenant routing is used. Keep values in ignored local Worker configuration or managed Worker secrets. The runtime suite generates its own temporary synthetic settings.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the technical baseline and [docs/verification.md](docs/verification.md) for the checks performed.
