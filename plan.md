# Reelcraft implementation plan — editor and dashboard

## Product direction

Preserve Reelcraft's premium "Cel Lab" visual identity: warm paper, coral accents, dark cinematic previews, Space Grotesk headings, DM Sans body copy, and compact creator-first navigation. Keep the product simpler than a nonlinear editor while allowing useful scene timing, prompt/style changes, reordering, transitions, script captions, audio mixing, and social export.

## Existing video studio architecture

Keep React/Vite, Express/tRPC, Drizzle/MySQL, Stripe, Google Gemini, managed object storage, and FFmpeg. Persist scene timing, transition, caption, and audio mix settings with each project. Server routes validate owner access and active-render locks. The FFmpeg worker prompts each provider clip with all saved scene beats it overlaps, splits returned clips at saved scene boundaries, stitches cuts/crossfades, burns optional script-derived captions, mixes narration/music, and stores the final MP4. Keep explicit render consent, credit settlement, and the tiered duration/style limits.

The existing export flow supports local MP4 download, share-sheet handoff, and TikTok/Instagram Reels/YouTube Shorts preflight presets. Add a zero-cost manual upload kit with the MP4, editable caption, optional narration-derived SRT sidecar, and destination metadata file. This remains a handoff: do not connect social accounts or claim direct posting. The researched roadmap is YouTube first, Instagram second, and TikTok only after its developer audit/approval path is clear. Direct account publishing also waits for a stable production domain and provider credentials; every public post must still require an immediate explicit user confirmation.

## Dashboard refinement — proposed v0

**Mode:** Redesign · Preserve. Use the user-selected Profound Mobbin web-screen pattern for compact analytics hierarchy, a practical filter/search strip, and a project table. Use the owner's requested darker overall color direction with Reelcraft's coral action color, official mark, page routes, project/editor APIs, payment flow, and creation flow. Recompose only the Studio landing page and its empty states; do not copy Profound branding or product content.

**Design read:** Creator workspace dashboard for independent short-form makers. The page should help a returning creator find a storyboard, see whether a render needs attention, and resume creating. It should also explain the next useful action to a signed-out or first-time visitor. The existing page has a dynamic date that can be misleading across time zones, sample cards that resemble saved projects, and a guest balance that implies an account-specific entitlement.

**Five dials:** visual variance 5/10 (recognizable product with a denser workspace and dark palette); motion 2/10 (short state transitions only); information density 6/10 (three creator KPIs, filter/search controls, and project rows); asset dependence 7/10 (use the real logo, current project thumbnails, and recorded UI screenshots); brand fidelity 9/10 (preserve the established typography, signature coral, navigation, and behavior).

**Four positioning answers:** Narrative role is a project library and action hub, not a marketing landing page. Viewing distance is a 1280px desktop and 375px phone. Visual temperature is dark, cinematic, and readable. Capacity is one clear title/action row, three compact KPIs, and a project table in the initial desktop viewport, with the composer directly below and reachable from the primary CTA.

### Design system

- **Movement:** Profound-inspired analytical workspace organization translated into a dark Reelcraft Cel Lab studio aesthetic.
- **Core principles:** Put saved work first; use a compact table and useful filters; show only account-backed metrics; distinguish samples from saved projects; keep creation one click away.
- **Color philosophy:** Default to layered charcoal for canvas and panels, warm off-white for confident reading, and Reelcraft coral for primary actions. Offer a readable warm-light alternative and remember the user's choice. Use green only for confirmed ready states and amber for queued/in-progress work; always pair color with a text label.
- **Layout paradigm:** Preserve the 248px desktop sidebar and mobile drawer. Reorder the Studio body to compact title/action row, three KPI cells, filter/search toolbar, recent-project table, then the existing composer and clearly labeled prompt starters. The primary action scrolls and focuses the existing idea field; it does not create a new workflow.
- **Signature elements:** Official Reelcraft coral film-bar mark, compact project rows with status chips, and the warm Cel Lab action color.
- **Interaction philosophy:** Actions keep the user's current prompt and settings. Project rows open existing projects. Search is scoped to the projects already loaded. Guests see an explicit sign-in state instead of fabricated account data. A labeled, keyboard-accessible theme switch applies globally and persists locally.
- **Animation:** Reuse 160–300ms ease transitions for hover, focus, loading, and save feedback. Avoid scroll choreography; honor reduced-motion preferences.
- **Typography:** Space Grotesk for display/headings and DM Sans for body/UI. Retain the existing label style and use readable 13–16px body text.
- **Brand essence:** A scene-by-scene short-video studio for creators who want to shape an idea before rendering. Personality: warm, precise, cinematic.
- **Brand voice:** Plain creator language; specific claims; no invented social proof. Example lines: “Your next short, built scene by scene.” “Start with an idea or script. Your storyboards and finished shorts will appear here.”
- **Logo and signature color:** Use the supplied official SVG mark through an image element rather than the current CSS-drawn approximation. Reelcraft coral `#f05d5e` remains the ownable signature color.

### Proposed dashboard copy

- Hero: **Your next short, built scene by scene.**
- Supporting line: **Turn an idea or script into a storyboard. Shape timing, voice, and music before you render.**
- Primary CTA: **Create a video** (scrolls to the existing composer).
- Secondary CTA: **Explore formats** (opens Brainstorm Lab).
- Project shelf: **Recent work** / **Pick up where you left off.**
- Empty library: **No projects saved yet.** / **Start with an idea, a full script, or a sample prompt. Your storyboards and finished shorts will appear here.**
- Guest balance: **Sign in to view your plan and credit balance.** Do not display the free-trial balance before an account is authenticated.
- Editor with no selected project: **No storyboard open.** / **Choose a project from Recent work, or start a video. Your scene prompts, timing, and sound settings will be ready to shape.**
- No rendered output: **Your rendered short will appear here.** / **After the render finishes, preview or download the MP4 from this panel.**
- Sample cards must be labeled as prompt starters and must not be counted as saved projects.

### Implementation approach and structure

- `client/src/pages/Home.tsx`: preserve the existing composer and editor state; make the Studio home project-first, replace false guest-credit/date/social-proof cues, and connect dashboard actions to existing flows.
- `client/src/components/DashboardOverview.tsx` (proposed): reusable hero, KPI cells, recent work, and honest loading/empty states.
- `server/studio.ts`: add an authenticated, owner-scoped, read-only aggregate query for project total and active/failed/ready status counts. No new writes or migrations are required.
- `client/src/components/RenderPanel.tsx` and `IdeaLab.tsx`: refine only relevant empty-state copy; preserve consent, privacy and provider disclosures.
- `client/src/index.css`: extend the Cel Lab tokens with dark and light themes and responsive dashboard styles; use 44px mobile touch targets and visible focus states. `client/index.html` applies the saved theme before paint to avoid a bright flash.
- `client/public/brand/reelcraft-mark.svg`: after design approval, self-host the exact existing official SVG mark and render it with `<img>`.
- `client/public/manus-routes.json`: no route change; keep the existing `/` declaration.

Use existing database and project assets, add no dependency and make no billable AI call. Keep the project name as Reelcraft; the owner is selecting a domain, so do not configure or purchase one.

## Protected contracts and rollback

Preserve navigation labels/routes, project and render APIs, scene controls, provider disclosures, Stripe checkout/webhook credit fulfillment, trial and paid-plan limits, explicit render-price consent, the social export handoff, and existing user data. Do not change pricing, trial eligibility, or claims about direct posting. The highest-risk change is moving a large Studio JSX section; isolate the new dashboard surface and leave editor and composer logic intact. Roll back by reverting the dashboard component/CSS and the read-only metrics route; no persisted data is changed.

## Project structure

- `client/src/pages/Home.tsx`: route-level navigation and current creator/editor state.
- `client/src/components/DashboardOverview.tsx`: Studio dashboard UI and KPI presentation.
- `client/src/components/IdeaLab.tsx`, `RenderPanel.tsx`, `SocialPublishPanel.tsx`: ideation, rendering/consent, and export handoff.
- `client/src/index.css`: existing Cel Lab design tokens, page and responsive rules.
- `server/studio.ts`: authenticated project and dashboard reads.
- `server/rendering.ts`, `server/media.ts`, `server/geminiVideo.ts`: render pipeline, FFmpeg assembly, and server-only Gemini calls.
- `shared/billing.ts`, `shared/editing.ts`: shared product limits, credit rules, and deterministic editor logic.
- `drizzle/schema.ts`, `drizzle/*.sql`: durable application schema and migrations.

## Approved dark-direction refinement

Continue in Extension mode with the established charcoal/coral tokens, typography, brand assets, and navigation. Correct only theme gaps, phone metadata readability, failed-render recovery, account-backed cost review, and the five-step journey labels. Preserve the current dials, with brand fidelity 10/10 for these bounded additions. The semantic `WorkflowJourney` cue shows the current stage without asserting completion percentages or requiring a new navigation model.

Use the existing protected render quote's `availableCredits` rather than a second balance source. Refresh this quote whenever review opens; it binds wallet balance and estimated cost to the server-checked quote version. Disable consent during refresh, on errors, or if access/credits are insufficient. A failed job returns to the saved storyboard or opens fresh retry review; neither action starts generation. Keep current render status and completed output independent of eligibility for another render, since reservation lowers the wallet balance. Use the existing modal primitive for focus containment and Escape behavior. No provider calls, database test writes, schema changes, new dependencies, or direct publishing are part of this refinement.
