# Reelcraft implementation plan — editor expansion

## Product direction

Preserve the existing premium "Cel Lab" visual identity, typography, warm paper/coral palette, dark cinematic previews, and compact creator-first navigation. Make Reelcraft more capable without exposing a professional nonlinear-editor workspace: every editing action should have a clear local effect and a reversible setting.

## Implementation approach

Keep React/Vite, Express/tRPC, Drizzle/MySQL, Stripe, Google Gemini, managed object storage, and FFmpeg. Extend saved project settings for a simple scene timeline: keep shot order, let a creator adjust one shot's duration while an adjacent shot automatically receives the time difference (so total project/script runtime remains fixed), select hard cut or crossfade between scenes, optionally burn readable captions derived deterministically from the complete saved narration script, and adjust narration/music mix levels. Show a compact proportional timeline and controls in the current scene editor, not a separate editing application.

Persist timeline/mix/transition/caption settings with the project. Use a reviewed additive Drizzle migration; validate shot-duration rebalance rules on the server and shared helper, validate owner access, and persist all edits before rendering. Pass the saved settings into the FFmpeg assembly stage. Apply crossfades only between scene boundaries, preserve the target runtime, keep vertical MP4 output, mix levels with FFmpeg, and generate subtitle cues locally from the existing narration without another AI call or provider cost. Keep the pre-render estimate/consent gate and reconcile credits after actual provider usage.

Add compact export presets for TikTok, Instagram Reels, and YouTube Shorts to the existing preflight. Presets guide format/caption/duration choices and download/share handoff; do not pretend to publish directly. Direct social-feed publishing remains outside this deliverable until the owner provides the required platform app credentials, scopes, account authorization, and app-review approval.

## Project structure

- `client/src/pages/Home.tsx`: studio composer, brainstorm-to-studio route, saved project and shot editor.
- `client/src/components/IdeaLab.tsx`: sourced ideation UI.
- `client/src/components/RenderPanel.tsx`: quote, explicit consent, render progress, output, share handoff.
- `client/src/components/SocialPublishPanel.tsx`: duration/platform preflight, export presets, caption and device share/download.
- `server/studio.ts`: authenticated project and shot edits, validation, total-duration-preserving shot rebalance.
- `server/rendering.ts`: access checks, quote, explicit user confirmation, transactional credit reservation, durable worker and provider adapters.
- `server/media.ts`: FFmpeg clip normalization, cut/crossfade scene stitching, subtitles, narration/music mix, final MP4.
- `server/geminiVideo.ts`: server-only Gemini video/TTS/music/text API adapter.
- `shared/billing.ts`: plan limits, credits and approximate provider-cost estimates.
- `shared/editing.ts`: deterministic editing defaults and pure timeline/caption helpers shared by app and tests.
- `drizzle/schema.ts`, `drizzle/*.sql`, `drizzle/meta/`: durable project settings and reviewed additive migrations.

## Constraints and acceptance boundary

Studio allows at most 120 seconds; Creator 60 seconds; Pro 90 seconds; Studio plan 120 seconds. The free trial remains 10 credits, a 60-second cap, and three styles. A script's complete word-count-estimated duration remains authoritative; no script is silently truncated. FFmpeg and provider work execute on the server, output media lives in managed storage, and account data remains private. Tests must be non-billable; do not start a real Gemini generation without a user-approved canary. Validate code, migration, local FFmpeg assembly, routes, and UI before checkpointing. Do not claim live Stripe checkout, direct social publishing, or a full nonlinear editor is ready without the required external account configuration and verification.
