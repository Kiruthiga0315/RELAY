# RELAY

RELAY is a consent-aware delivery recovery project for the AccioJob India AI Open, Round 2, Forward Deployed Engineer track (Build). A transport management system (TMS) records failed delivery attempts as non-delivery reports (NDRs). RELAY's goal is to turn those reports into customer-confirmed recovery actions and give operators evidence that the TMS recorded the intended change.

Phase 01A provides a React and Vite landing page and a separate Hono health handler in one strict TypeScript repository. Zod is installed for future validation. ESLint checks the source, Vitest exercises the health handler, and Wrangler is configured for future local Worker execution.

## Local setup

Use Node.js 24.13.0 or newer within the Node 24 LTS major, npm 11.6.2 or newer within npm 11, and Git. Run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open the loopback URL printed by Vite. No account or environment values are required for Phase 01A.

| Script | Purpose |
| --- | --- |
| `npm run dev` | Start Vite for frontend development. |
| `npm run typecheck` | Check frontend, Worker, and tooling and test TypeScript. |
| `npm run lint` | Check project sources with ESLint. |
| `npm test` | Run the Vitest suite once. |
| `npm run build` | Type-check and produce a frontend build in `dist/`. |
| `npm run dev:worker` | Start Wrangler in local mode for the Worker entry point. Local Worker runtime verification is scheduled for Phase 01C. |

## Health contract

The Worker handler returns HTTP 200 and the following JSON for `GET /api/health`.

```json
{"status":"ok","service":"relay","phase":"01A"}
```

Vite serves the frontend on a separate development server. The health result covers the Hono HTTP handler. Live TMS integration, AI, Durable Objects, and deployment remain unverified, and customer and operator workflows are planned.

## Private reference material

Keep the official pilot pack, raw customer data, and credentials outside the repository. Use synthetic data in tests. The owner-supplied execution specification is a local reference and is ignored at its original path. The blank [.env.example](.env.example) documents reserved server-side names for future phases. Keep their values in local Worker configuration or managed Worker secrets when those features are implemented.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the technical baseline and [docs/verification.md](docs/verification.md) for the checks performed.
