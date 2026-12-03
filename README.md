# Reelcraft — AI Video Studio

Reelcraft is a premium-style AI short-video studio. Creators can brainstorm a concept, create a script-led storyboard, edit each shot's prompt/style/order and timing, choose cut or crossfade transitions, add script-derived captions, and balance narration/music levels. After reviewing an estimate and explicitly approving, they can request a Gemini render. The server assembles the clips into a private MP4 for playback, download, or device-share handoff.

> **Editing scope:** Reelcraft keeps the editor focused rather than imitating a full nonlinear workstation. A simple proportional timeline shows scene lengths; changing one scene rebalances the others to preserve the saved total runtime. Users can edit each prompt/style, reorder shots, select clean cuts or soft crossfades, toggle captions, and set narration/music levels. The renderer automatically normalizes generated footage and applies those settings. It does not provide raw-footage imports, frame-accurate source in/out trimming, keyframes, or multitrack editing.
>
> **Social publishing scope:** Export-target preflight covers TikTok, Instagram Reels, and YouTube Shorts using the shared vertical 9:16, 720p H.264 MP4. Target choice tailors the checklist and share title; it does not transcode a different file. Download and device share-sheet handoff are implemented. Direct account connection/server-side feed posting are not enabled; Reelcraft never posts in the background.

## Product limits and plans

The source of truth for plans, style access, clip planning, and credit costs is [`shared/billing.ts`](shared/billing.ts).

| Access | Price | Monthly credits | Maximum video | Visual styles |
| --- | ---: | ---: | ---: | --- |
| Free trial | Free for 7 days | 10 trial credits | 60 seconds | First 3 styles |
| Creator | $19/month | 120 | 60 seconds | All 8 styles |
| Pro | $49/month | 400 | 90 seconds | All 8 styles |
| Studio | $99/month | 700 | 120 seconds | All 8 styles |

The eight styles are 3D Toon, Realistic, Claymation, Anime, Watercolor, Stop motion, Cinematic, and Dreamscape. Credit packs are separate one-time purchases: Starter $9/40 credits, Creator $29/150 credits, and Studio $79/500 credits. Prices and grants are USD catalog defaults; change them only in the shared catalog so UI and server remain aligned.

A script is estimated at 150 words per minute. Reelcraft preserves the complete script and blocks creation/rendering if its estimated runtime exceeds the account's plan cap. Free accounts retain the 60-second and three-style limits even if they later buy credit packs. Paid credits do not expire with the trial.

The render quote reserves enough app credits for the planned clip count and permitted retries. Actual app-credit settlement is based on generated media usage; unused reservations are returned. Provider-cost estimates are approximate and may change with Google's pricing, output duration, resolution, and model behavior. Google bills the owner of the configured Gemini API key separately from Reelcraft credits.

## What the rendering pipeline does

The render flow is: brainstorm or enter a prompt → create a saved storyboard → edit/reorder and time scenes → choose cuts/crossfades, captions, and audio levels → review plan/style/credit/provider-cost eligibility → explicitly confirm the consent and billing panel → queue a durable generation job → request Gemini video plus non-muted optional TTS/Lyria audio → normalize, caption, transition, and mix with FFmpeg → save the MP4 to managed storage → play, download, or hand off to a platform-aware device share sheet.

The current provider adapter uses these Google Interactions API models:

- `gemini-omni-1.1-flash` for portrait video clips
- `gemini-3.8-flash-tts` for verbatim narration
- `lyria-3.5` for instrumental soundtrack generation
- `gemini-3.8-flash` for Brainstorm Lab text generation

The model names and documented request surfaces were checked against Google's current API model catalog and developer documentation. That is not a substitute for a real end-to-end render: this project intentionally does not launch a billable provider generation during setup or routine testing. Complete a first live render only after reviewing the cost and provider-data disclosure in the app.

The final video is encoded as vertical 720×1280, 30 fps MP4. Each fixed-duration Gemini clip prompt includes every saved scene beat it overlaps; FFmpeg then splits the returned clip at exact saved scene boundaries before applying clean cuts or scene-boundary crossfades. This preserves the provider clip plan and credit reservation while honoring in-clip timing changes. FFmpeg can burn captions timed proportionally from the complete saved script and mix narration/music at saved levels. A 0% level skips that audio provider call; shorter generated music loops to the requested video length. Caption timing is script-proportional, not provider word-alignment. Output and intermediate file-size limits are enforced. Render records, provider interaction IDs, credit reservations, and leases are stored in MySQL; a server-side recovery loop resumes eligible jobs after a restart. The application authenticates media delivery and supports HTTP Range requests for playback.

## Architecture

```mermaid
flowchart LR
  UI[React + Vite workspace] -->|tRPC| API[Express + tRPC]
  UI --> Lab[Brainstorm Lab]
  API --> Auth[Manus OAuth/session]
  API --> DB[(Managed MySQL / Drizzle)]
  API --> Stripe[Stripe Checkout + signed webhooks]
  API --> Worker[Durable leased render worker]
  Worker --> Gemini[Google Gemini Interactions API]
  Worker --> FFmpeg[FFmpeg / ffprobe]
  Worker --> Storage[Managed object storage]
  UI -->|authenticated Range proxy| Storage
  UI -->|MP4 + caption handoff| Share[Device share sheet / download]
```

### Main modules

- **Client:** React 19, TypeScript, Vite, TanStack Query, and tRPC. The main workspace, prompt-led draft creation, Brainstorm Lab, shot editor, plan selection, and billing history live in [`client/src/pages/Home.tsx`](client/src/pages/Home.tsx). Render consent/progress/export is in [`client/src/components/RenderPanel.tsx`](client/src/components/RenderPanel.tsx).
- **Brainstorm Lab:** [`server/ideation.ts`](server/ideation.ts) and [`shared/viralFormats.ts`](shared/viralFormats.ts) provide topic/audience/goal ideation and source-linked short-form patterns. Patterns are guidance, not guarantees of virality or live trend statistics.
- **Studio API:** [`server/studio.ts`](server/studio.ts) owns saved projects/shots, enforces style/duration limits, persists timing and final-edit settings, validates shot rebalancing, and locks changes while a render is active. [`shared/editing.ts`](shared/editing.ts) provides deterministic timing and caption-cue logic.
- **Rendering:** [`server/rendering.ts`](server/rendering.ts) validates access, reserves and settles credits, persists render jobs/segments, coordinates provider interactions, and recovers expired worker leases. [`server/geminiVideo.ts`](server/geminiVideo.ts) is the server-only Google adapter. [`server/media.ts`](server/media.ts) normalizes video, cuts/crossfades scene groups, burns optional captions, loops/mixes audio, and assembles the final MP4.
- **Billing:** [`server/billing.ts`](server/billing.ts) creates authenticated Checkout/Portal sessions and fulfills credits from signed, deduplicated Stripe events. [`shared/billing.ts`](shared/billing.ts) is the shared plan/pricing source of truth.
- **Media delivery:** [`server/media.ts`](server/media.ts) assembles media; [`server/_core/index.ts`](server/_core/index.ts) exposes authenticated `/api/renderings/:jobId/media` delivery with Range support; [`server/storage.ts`](server/storage.ts) stores private generated files.
- **Persistence:** [`drizzle/schema.ts`](drizzle/schema.ts) defines users, entitlements, wallets/ledger, Stripe history, projects/shots, render jobs, and render segments. Checked-in SQL and Drizzle snapshots live in `drizzle/` and `drizzle/meta/`.
- **Operations:** [`Dockerfile`](Dockerfile) installs FFmpeg/FFprobe and DejaVu Sans for subtitles, builds the app, and starts the production server. The unauthenticated readiness route is `GET /api/health`.

## Requirements

- Node.js 22 and pnpm 10.18.0.
- MySQL-compatible managed database.
- Gemini API key with access to the configured video, TTS, music, and text models.
- Stripe test/live credentials and an endpoint signing secret for the webhook mode being used.
- Manus OAuth and storage services for the standard managed deployment.
- FFmpeg and FFprobe for local production-like rendering; the Docker image installs them with DejaVu Sans for caption rendering.

## Local development

```bash
corepack enable
corepack prepare pnpm@10.18.0 --activate
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm dev
```

The Express/Vite development server listens on `0.0.0.0` and honors `PORT`, defaulting to `3000`. The managed Sandbox supplies project environment values. For a standalone machine, configure the environment below and use a compatible OAuth and storage implementation. Do not commit `.env` files or credentials.

Production-like local build:

```bash
pnpm check
pnpm test
pnpm build
pnpm start
```

The production server serves the client bundle from `dist/public`; the build bundles the server to `dist/index.js`.

## Environment and secrets

In Manus WebDev, use managed project configuration/integrations. For a standalone environment, store these in the process environment or a local untracked `.env` file.

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP listener; defaults to `3000`. |
| `DATABASE_URL` | MySQL connection for user, billing, project, and render state. |
| `GEMINI_API_KEY` | Server-only Google Gemini API key. Never expose it in browser code or logs. |
| `RENDER_MAX_CONCURRENT_JOBS` | Maximum active render claims across app instances sharing a database. Defaults to `1`. Use the same value on each instance. |
| `RENDER_DAILY_BUDGET_CENTS` | Daily estimated Gemini render budget in USD cents, reset at midnight UTC. Defaults to `2500`. Set to `0` to block render submissions. Use the same value on each instance. |
| `STRIPE_SECRET_KEY` | Server-side Stripe Checkout/Portal API. |
| `STRIPE_WEBHOOK_SECRET` | Verifies raw Stripe webhook requests. Configure separately for each endpoint/mode. |
| `VITE_STRIPE_PUBLISHABLE_KEY` | Browser-safe key managed by the Stripe integration. |
| `MANUS_PROJECT_ID`, `MANUS_OAUTH_API_URL`, `MANUS_OAUTH_PORTAL_URL`, `MANUS_JWT_SECRET` | Manus OAuth identity/session configuration. |
| `MANUS_API_URL`, `MANUS_API_KEY` | Managed storage service credentials used by the storage adapter. |

`GET /api/platform/config.js` exposes only an allowlisted subset of browser-safe project configuration. Never serialize the environment to the client.

## Database migrations

The schema uses reviewed, additive migrations. Apply pending checked-in migrations with:

```bash
pnpm db:migrate
```

Generate a new migration, review its SQL and snapshot, then apply it:

```bash
pnpm exec drizzle-kit generate
pnpm db:migrate
```

`pnpm db:push` combines generation and application; prefer the reviewed two-step flow. In the managed WebDev project, development and production share the database. Migrations affect that shared database. Do not run destructive resets or drops against it.

## Stripe and credit fulfillment

Stripe Checkout is created server-side. The app never grants access from the browser's success URL. The webhook route `POST /api/stripe/webhook` reads the exact raw body, verifies `stripe-signature`, and grants subscription/credit-pack credits only when a signed event confirms successful payment. Event IDs and credit-ledger source keys are unique to prevent duplicate grants on webhook retries. Pending, canceled, and completed purchases are retained in billing history.

Run a complete Stripe Checkout in staging with test-mode credentials and a test card. Verify delivery to the staging webhook, exactly one credit grant after redelivery, and the resulting billing status in the app. Configure the intended live account and production webhook separately after the staging checks pass.

Subscription checkout requests reuse the current one-hour Stripe session for the same plan and origin. The app persists the request and its idempotency key before creating the session. A checkout with an unresolved result remains blocked until it can be reconciled, including by support when the Stripe retry window has passed.

## Social export status

The export panel plays the finished video, accepts an editable caption, downloads the authenticated MP4, and passes the actual file and caption to the device share sheet where supported. Its destination selector prepares a platform-specific checklist for TikTok, Instagram Reels, or YouTube Shorts; the file itself remains universal vertical 9:16, 720p H.264 MP4. It shows duration-fit and setup notes with source links, and treats TikTok's duration as account-specific.

The **manual upload kit** adds a caption `.txt`, optional narration-derived `.srt`, destination metadata `.json`, and a link to the selected platform. Subtitle timing is estimated proportionally from the script, not word-aligned. The user uploads the files in the social platform and reviews privacy/audience settings there; Reelcraft does not connect an account or publish through this kit.

Direct publishing remains deliberately disabled. The research-ranked path is YouTube first, Instagram Reels second, and TikTok only after its developer audit/approval requirements are satisfied. OAuth credentials, stable production callback domain, platform-specific approvals, and explicit confirmation immediately before every post are required before a connector can be enabled. Keep authenticated MP4 download and device-share fallback available; never imply that the manual upload kit posts automatically.

## Release verification

Run the non-billable checks before shipping:

```bash
pnpm check
pnpm test
pnpm build
```

The database-backed regression suite uses fake Gemini and object storage with real MySQL and FFmpeg. Apply the checked-in migrations to a disposable loopback MySQL database named `reelstudio_test` and set `REELSTUDIO_TEST_DATABASE_URL` to its URL before running `pnpm test`. GitHub Actions runs this suite with disposable MySQL.

the launch-readiness branch passed 30 tests, including quote and reservation, rendering with audio, FFmpeg assembly, settlement, worker takeover, and usage caps. A separate HTTP check against the built server used signed test sessions and local storage fixtures. The owner could stream a byte range and download the finished video. An anonymous request returned 401 and a different account received 404, both before storage was contacted. A signed synthetic Stripe Checkout event granted credits once across two webhook deliveries.

Apply migration `0006_release_limits` before rolling out render admission and subscription checkout changes. Jobs that cannot claim a render slot stay queued. Every clip, narration, and music submission reserves its estimated cost against the shared daily budget, including retries. A rejected render refunds the app credit reservation. Keep provider billing controls in place because the app budget uses estimates.

Draft script and brainstorm share a limit of 10 provider requests per member per UTC day and 100 per deployment using the same database. A request counts once it reaches the provider-call boundary, including provider errors. Deploy migration `0005_ideation_usage` first so these endpoints can reserve capacity.

### Staging checks before routing traffic

Use a staging deployment with its own database and private storage. Apply pending migrations to the verified target and confirm `/api/ready` returns 200.

1. Sign in through the staging OAuth callback, confirm the session persists after reload, and sign out.
2. With a private staging fixture, verify an owner can play and download the video and a second account is denied.
3. Complete Stripe test-mode Checkout and verify webhook delivery and credit fulfillment as described above.
4. Verify the Gemini account tier and review consent and pricing before the first paid render. Keep one render worker until a second instance has recovered an interrupted staging job using shared storage and settled credits exactly once. An accepted provider request can be submitted again after a crash if its interaction ID was never saved.

The local checks used disposable services. Provider credentials and behavior, staging checkout, and recovery across staging instances still need verification. GitHub Actions builds and boots the production image with disposable MySQL and checks readiness. Repeat the startup check on the target runner.

The dark-first workspace includes a Brief → Storyboard → Cost Review → Render → Export cue. Failed renders keep the storyboard intact and offer a fresh retry cost review, never automatic new generation. The protected quote returns the authenticated credit balance alongside the reservation and estimated provider charge; confirmation stays disabled during refresh, on errors, and for insufficient credit/access. Active render progress and completed downloads remain visible even if the remaining balance cannot fund another render. The export kit is manual MP4/caption/SRT/metadata handoff, not direct posting.

## Build and deployment

Build the production image from the repository root:

```bash
docker build -t reelcraft .
docker run --rm -p 3000:3000 \
  -e PORT=3000 \
  -e DATABASE_URL='<configured-at-runtime>' \
  -e GEMINI_API_KEY='<configured-at-runtime>' \
  reelcraft
```

Provide remaining OAuth, Stripe, and storage variables through a secret manager; do not put real values in an image, command history, source, or Git. The container uses Node 22, pnpm 10.18.0, FFmpeg/FFprobe, and DejaVu Sans. Persistent records and media belong in MySQL and managed object storage, not the container filesystem. Use `/api/health` for a database connectivity check and `/api/ready` for traffic routing. Readiness verifies the schema and required OAuth, storage, Stripe, and Gemini settings. Verify the actual integrations in staging.

For deployments outside Manus, replace the Manus-specific OAuth/session and storage adapters and migrate sample artwork from `/manus-storage/` paths. The managed platform owns the stable storage route and the official project Preview.

## Security and operational notes

- All project and billing procedures require an authenticated session and restrict records to the current user.
- All Gemini calls run server-side. Render quotes and consent disclose approximate Google provider charges and transfer of prompts/scripts to Google; the user must confirm before render start.
- Credit balances are reserved transactionally and settled/refunded idempotently.
- Generated media is accessed through an authenticated owner check and is returned with `Cache-Control: private, no-store`.
- Stripe webhook fulfillment remains behind signature verification and idempotency.
- Keep `DATABASE_URL`, Gemini/Stripe secrets, OAuth session secrets, and storage credentials out of client bundles, logs, and Git.
- A worker lease allows another application process to recover queued/running/assembling jobs after the original process stops. Do not scale worker concurrency without preserving the database lease and shared-storage assumptions.

## Further reading

- Product outcomes and remaining scope: [`TODO.md`](TODO.md)
- Shared plans, credits, style catalog, and durations: [`shared/billing.ts`](shared/billing.ts)
- Project routes: [`client/public/manus-routes.json`](client/public/manus-routes.json)
- Official [Gemini video API documentation](https://ai.google.dev/gemini-api/docs/omni), [Gemini speech generation](https://ai.google.dev/gemini-api/docs/speech-generation), [Lyria music generation](https://ai.google.dev/gemini-api/docs/music-generation), and [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing)
