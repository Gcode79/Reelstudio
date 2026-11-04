# Reelcraft brand specification — dashboard v0

## Identity and assets

- **Product:** Reelcraft, a scene-by-scene short-video studio for independent creators.
- **Official mark:** Existing HTTPS SVG referenced by the quoted `logoUrl` in `app.config.ts`. After design approval, copy that exact asset to `client/public/brand/reelcraft-mark.svg` and use it through an `<img src="/brand/reelcraft-mark.svg">`; do not redraw the mark with CSS.
- **Current product screenshots:** signed-out, scrubbed preview captures saved for before/after review. They contain no real project or account data.
  - Desktop 1280×900: `.design-reference/reelcraft-dashboard/before-desktop.png`
  - Mobile 375×812: `.design-reference/reelcraft-dashboard/before-mobile.png`
- **Primary reference:** Profound web workspace on Mobbin. Use its compact sidebar, metric hierarchy, filters/search, and dense table as information-architecture cues; do not reuse Profound branding or product content.
  - Mobbin record: https://mobbin.com/explore/screens/3d9c8855-4143-4b8d-91c7-2917faad1b0c
  - Local reference capture: `.design-reference/mobbin/profound-prompts-table.webp`
- **Adaptation:** Keep Reelcraft's warm neutral canvas and coral action color. Use a concise overview, three account-backed KPIs, project filters/search, and a status-forward project table. On phones, each project row stacks into a compact card so its title, updated time, length, and render state remain readable.
- **Product imagery:** Existing Reelcraft sample/storyboard thumbnails in `client/src/pages/Home.tsx`. Keep samples distinct from real, saved user projects.

![Reelcraft dashboard before — desktop](.design-reference/reelcraft-dashboard/before-desktop.png)

![Reelcraft dashboard before — mobile](.design-reference/reelcraft-dashboard/before-mobile.png)

![Profound analytics-table reference — Mobbin](.design-reference/mobbin/profound-prompts-table.webp)

## Existing visual tokens to preserve

| Token | Value | Role |
|---|---|---|
| Paper | `#fffaf0` | Main canvas |
| Deep paper | `#f7f0e3` | Sidebar and secondary surface |
| Panel | `#fffdf8` | Cards and controls |
| Ink | `#302d2a` | Main text |
| Soft ink | `#58524c` | Supporting text |
| Muted ink | `#918981` | Labels and secondary metadata |
| Coral | `#f05d5e` | Signature color and primary actions |
| Deep coral | `#e54d50` | Hover/action emphasis |
| Pale coral | `#fff0e9` | Selected states |
| Gold | `#f3b448` | Warm queue/progress accent |
| Line | `#eae3d7` | Borders and dividers |
| Green | `#49846a` | Confirmed-ready state |

- **Typography:** Space Grotesk for headings and numeric metrics; DM Sans for body and controls. Both are already loaded by `client/index.html`.
- **Spacing:** 4px base rhythm, using existing 8/12/16/24/32px steps and 42px desktop page inset.
- **Radius and elevation:** 8–14px controls/cards; one restrained warm shadow level. Keep the current 248px desktop sidebar, sticky 60px top bar, and 1290px content width.
- **Motion:** Existing 160–300ms state/hover transitions. No decorative animation; preserve clear focus rings and reduced-motion behavior.

## Approved dashboard and theme direction

- Default the whole app to a layered charcoal treatment for the page, sidebar, panels, and table. Use warm off-white text and keep Reelcraft coral `#f05d5e` for primary actions.
- Provide a clearly labelled, keyboard-accessible light/dark toggle on every app view. Start in dark mode and remember the user's choice locally across reloads; apply it before the first paint to avoid a flash of the wrong palette.
- The light alternative retains the original warm-paper and coral palette. Preserve readable contrast, visible focus rings, and text labels alongside status colors in both modes.
- The exact Mobbin preview URL supplied by the owner redirects to Mobbin's public landing/login page in this browser, so do not claim it was directly inspected. The local Profound screenshot above is a separate screen-level reference, not the exact linked preview.

## Copy voice

- **Personality:** warm, precise, cinematic.
- **Copy standard:** plain, specific, creator-first. Never imply an account balance or trial entitlement before sign-in. Never present a sample prompt as a saved project. Remove invented avatar/social-proof cues.
- **Dashboard hero:** “Your next short, built scene by scene.”
- **Subhead:** “Turn an idea or script into a storyboard. Shape timing, voice, and music before you render.”
- **Primary CTA:** “Create a video.”
- **Secondary CTA:** “Explore formats.”
- **Library empty state:** “No projects saved yet.” Body: “Start with an idea, a full script, or a sample prompt. Your storyboards and finished shorts will appear here.”
- **Guest KPI:** “Sign in to view your plan and credit balance.”
- **Editor empty state:** “No storyboard open.” Body: “Choose a project from Recent work, or start a video. Your scene prompts, timing, and sound settings will be ready to shape.”
- **Render empty state:** “Your rendered short will appear here.” Body: “After the render finishes, preview or download the MP4 from this panel.”

No owner-written `.agents/product-marketing.md` was present, so these drafts use only verified existing product behavior and make no customer, performance, or virality claims.
