# Reelcraft — AI Video Studio

Reelcraft is a premium-style, web-based short-form video storyboard studio. This repository contains the first application version: a signed-in creator workspace, persistent storyboard drafts, per-shot prompt/style editing and reordering, trial and subscription entitlements, Stripe Checkout, and billing history.

> **Current scope:** Reelcraft currently saves and edits storyboards; it does **not** render video, generate voiceover, or generate music. The narration/music switches are UI preferences only, and no media-rendering provider or generation worker is connected. The `generation_jobs` table is a persistence scaffold, not an active job queue. See [`TODO.md`](TODO.md) for remaining product work.

## Contents

- [Product behavior and defaults](#product-behavior-and-defaults)
- [Architecture](#architecture)
- [Requirements](#requirements)
- [Local development](#local-development)
- [Environment configuration](#environment-configuration)
- [Database and migrations](#database-and-migrations)
- [Stripe billing and webhooks](#stripe-billing-and-webhooks)
- [Quality checks](#quality-checks)
- [Build and deployment](#build-and-deployment)
- [Security and operational notes](#security-and-operational-notes)
- [Roadmap](#roadmap)

## Product behavior and defaults

The catalog and entitlements are centralized in [`shared/billing.ts`](shared/billing.ts), and checked by server procedures rather than trusted from the browser.

| Access/product | Current default |
| --- | --- |
| Free trial | 7 days, 10 trial credits, 60-second maximum, first 3 visual styles |
| Paid video cap | 120 seconds |
| Visual styles | 3D Toon, Realistic, Claymation, Anime, Watercolor, Stop motion, Cinematic, Dreamscape |
| Creator | $19/month, 120 credits per paid billing period |
| Pro | $49/month, 400 credits per paid billing period |
| Studio | $99/month, 1,000 credits per paid billing period |
| Starter credit pack | $9 once, 40 credits |
| Creator credit pack | $29 once, 150 credits |
| Studio credit pack | $79 once, 500 credits |

All prices are USD defaults implemented with Stripe inline `price_data`; they are not Stripe Price IDs. Update the shared catalog deliberately so the UI and server continue to agree. Credit eligibility is checked at one credit per started minute. Since rendering is not implemented, no render currently consumes credits.

A trial starts once per signed-in account. Trial and paid balances are tracked separately: expired trial credits are not usable, while purchased credits remain available on the free plan. Free accounts retain the 60-second and three-style limits even when they have purchased credits; an active paid subscription unlocks the full catalog and two-minute cap.

## Architecture

```mermaid
flowchart LR
  Browser[React + Vite workspace] -->|tRPC over HTTP| API[Express + tRPC]
  API --> Auth[Manus OAuth/session verification]
  API --> Billing[Billing and entitlement services]
  API --> Studio[Storyboard project and shot services]
  Billing --> DB[(Managed MySQL via Drizzle)]
  Studio --> DB
  Billing <-->|Hosted Checkout and Portal| Stripe[Stripe]
  Stripe -->|Signed raw-body webhook| Webhook[/api/stripe/webhook]
  Webhook --> Billing
```

### Main components

- **Client:** React 19, TypeScript, Vite, TanStack Query and tRPC React. The primary workspace is [`client/src/pages/Home.tsx`](client/src/pages/Home.tsx); the current experience is organized into studio, shot editor, plan selection, and billing views.
- **Server:** Express hosts the Vite development middleware or production static bundle, tRPC at `/api/trpc`, the OAuth callback, health check, and Stripe webhook. Entry point: [`server/_core/index.ts`](server/_core/index.ts).
- **Authentication:** The app uses Manus OAuth. The OAuth callback creates/updates the application user and signs the session cookie. User-owned tRPC procedures use the authenticated user ID.
- **Billing:** [`server/billing.ts`](server/billing.ts) creates authenticated Stripe Checkout and Customer Portal sessions, reports account entitlements, checks duration/style/credit eligibility, and records billing history. Catalog values live in `shared/billing.ts`.
- **Storyboard:** [`server/studio.ts`](server/studio.ts) creates a draft with three starter shots, retrieves user-owned projects, updates only a shot's prompt/style, reorders all shots, and reports any stored generation-job rows.
- **Persistence:** Drizzle ORM and MySQL are used through [`drizzle/schema.ts`](drizzle/schema.ts). Tables cover users, billing accounts, credit wallets and ledger entries, subscriptions, payments, processed Stripe events, video projects, shots, and generation-job status.
- **Static assets:** Sample artwork is referenced through Manus-managed `/manus-storage/` paths. Those paths are served by the Manus platform and are not bundled as ordinary local image files; deployments outside Manus must migrate or replace the assets.

### Request surfaces

- `GET /api/health` — unauthenticated health response.
- `GET /api/oauth/callback` — OAuth code exchange and session creation.
- `/api/trpc` — application API. Main namespaces: `auth`, `billing`, and `studio`.
- `POST /api/stripe/webhook` — signed Stripe event handler. It receives the raw request body before JSON parsing so Stripe signature verification uses the original bytes.

The Web page route manifest is [`client/public/manus-routes.json`](client/public/manus-routes.json). Keep it aligned with actual page routes if new routes are added.

## Requirements

- Node.js 22 (the Docker image uses Node 22).
- pnpm 10.18.0 (pinned by `packageManager` and the Dockerfile).
- A MySQL database for application state.
- A configured Manus OAuth environment for login.
- Stripe test credentials and a webhook signing secret to exercise Checkout locally.

## Local development

From the repository root:

```bash
corepack enable
corepack prepare pnpm@10.18.0 --activate
pnpm install --frozen-lockfile
pnpm dev
```

The Express/Vite development server listens on `0.0.0.0` and uses `PORT` when set; otherwise it uses port `3000`. The Manus sandbox loads its managed project environment automatically. A standalone machine must provide the required database, OAuth, and Stripe configuration described below; without the Manus OAuth project settings, sign-in will not work.

For a production-mode local run:

```bash
pnpm build
pnpm start
```

The server serves the compiled client from `dist/public`. Do not commit a `.env` file; `.env` and common local variants are ignored by Git.

## Environment configuration

Use the Manus project configuration/managed integrations for deployed values. For local development, provide values through an untracked `.env` file or your shell environment. Never put real credentials in source, README examples, client code, or GitHub.

| Variable | Used for | Notes |
| --- | --- | --- |
| `PORT` | HTTP listener | Optional; defaults to `3000`. |
| `NODE_ENV` | Development/production behavior | `pnpm dev` sets development; `pnpm start` sets production. |
| `DATABASE_URL` | Drizzle/MySQL connection | Required for database commands and persistent application features. |
| `MANUS_PROJECT_ID` | OAuth application identity | Provided by the configured Manus project. |
| `MANUS_OAUTH_API_URL` | Server-side OAuth code exchange and user lookup | Required for Manus login. |
| `MANUS_OAUTH_PORTAL_URL` | Browser login portal URL | Public platform configuration; do not substitute a secret. |
| `MANUS_JWT_SECRET` | Signs/verifies application session tokens | Server-only secret. |
| `STRIPE_SECRET_KEY` | Server-side Stripe API calls | Use test-mode credentials in development. |
| `STRIPE_WEBHOOK_SECRET` | Verifies Stripe webhook signatures | Use the signing secret for the webhook endpoint receiving the event. |
| `VITE_STRIPE_PUBLISHABLE_KEY` | Stripe integration browser-safe key | Supplied by the managed Stripe integration; hosted Checkout itself is created server-side. |

The application exposes only a small allowlist of public Manus configuration in [`server/_core/publicConfig.ts`](server/_core/publicConfig.ts). Do not serialize `process.env` or expose server-only keys to the browser.

## Database and migrations

Schema declarations are in `drizzle/schema.ts`; migration output is in `drizzle/` and tracked in `drizzle/meta/`.

```bash
# Apply checked-in migrations (requires DATABASE_URL)
pnpm db:migrate

# For a schema change: generate first, inspect the SQL, then apply it
pnpm exec drizzle-kit generate
pnpm db:migrate
```

`pnpm db:push` is also present and generates/applies schema changes in one command; prefer the two-step workflow above so generated SQL can be reviewed before applying it. Use additive, forward-compatible migrations where possible.

**Managed database caution:** In the Manus WebDev project, development and production share the managed database. Migration writes affect that shared database. Review generated SQL and coordinate schema changes carefully; do not use destructive reset/drop commands against managed data.

## Stripe billing and webhooks

1. Configure the Stripe integration or provide test-mode `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` values in the runtime environment.
2. Create a signed webhook endpoint that forwards to `POST /api/stripe/webhook`. For local Stripe CLI testing, for example:
   ```bash
   stripe listen --forward-to localhost:3000/api/stripe/webhook
   ```
   Set the signing secret printed by the CLI only in the local environment; do not commit it.
3. The server verifies the `stripe-signature` against the exact raw request body. Invalid signatures are rejected.
4. The authenticated client requests a server-created Checkout URL. Subscription and credit-pack metadata identify the account/product; the browser cannot set its own grant amount.
5. Credit grants are applied server-side only after the verified Stripe event confirms successful payment. Webhook event IDs and credit-ledger source keys are deduplicated so Stripe retries do not grant credits twice. Open and canceled sessions are represented in billing history.

Checkout uses Stripe-hosted pages; the client returns to the app after success or cancellation. Subscription events also update the stored plan and subscription status. The current billing portal requires an existing linked Stripe customer.

For production payments, configure production Stripe credentials and webhook endpoint through the appropriate deployment integration, verify the endpoint's event subscriptions and delivery status, and test the complete purchase/refund/cancellation lifecycle before accepting customers. Do not use test credentials for live charges.

## Quality checks

Run these commands before submitting a change:

```bash
pnpm check
pnpm test
pnpm build
```

`pnpm check` runs TypeScript without emitting files. `pnpm test` runs Vitest. `pnpm build` creates the client bundle and bundles the Express server into `dist/`.

## Build and deployment

The repository includes a [`Dockerfile`](Dockerfile) that uses Node 22 and pnpm 10.18.0, installs from the frozen lockfile, builds the client/server, and starts `dist/index.js` on port `3000` (or the runtime-provided `PORT`). Configure the deployment health path as `/api/health` and provide all required runtime secrets and a persistent MySQL database. The database and Stripe credentials are runtime configuration; they are not needed to compile the application.

When deploying outside Manus, also replace or migrate the Manus-managed sample artwork paths and provide an OAuth implementation compatible with the server's session expectations. The app's current preview artwork URLs depend on the Manus storage route.

## Security and operational notes

- Billing and project procedures require an authenticated session and scope database reads/writes to the current user.
- Checkout return origins must match the browser request origin; never accept arbitrary return URLs from clients.
- Webhook fulfillment must remain behind Stripe signature verification and idempotency handling.
- Keep Stripe secret keys, webhook secrets, database URLs, and session secrets server-side and out of Git.
- Avoid logging payment credentials or full secret environment values.
- The generated billing catalog is centralized in `shared/billing.ts`; enforce new limits in server code as well as UI copy.

## Roadmap

See [`TODO.md`](TODO.md) for the outcome list. Major remaining work includes integrating actual video rendering, narration/voiceover and music generation; wiring generation-job creation and credit consumption to a worker/provider; and completing end-to-end media generation and export flows. The present storyboard and billing prototype should not be represented as a production media-rendering service until those pieces are implemented.
