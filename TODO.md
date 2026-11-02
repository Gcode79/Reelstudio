# Reelcraft implementation outcomes

- [ ] **AI short creation and scene editor** — Generate AI video shorts from user input with a maximum finished duration of two minutes. Offer 3D toon, realistic animation, and other plan-eligible visual styles for generated shots. Provide a shot-based editor where users can adjust only each shot’s scene prompt and visual style. Allow users to reorder shots before regenerating or exporting the video. Generate narration voiceover and music as part of each video project.

- [ ] **Trial and subscription entitlements** — Provide a free trial capped at 60-second videos, 10 generation credits, and access to three visual styles. Enforce these trial restrictions throughout the subscription flow; do not allow a trial account to exceed the duration, credit, or style caps.

- [x] **Paid checkout and credit packs** — Offer Creator, Pro, and Studio subscription checkout, with plan-specific credit grants only after successful payment is confirmed. Support separate purchases of generation credits for users who need additional capacity. Keep subscription/credit-pack catalog, amounts, currency, and grant amounts centralized and consistent between the UI and server.

- [ ] **Persistent user, project, usage, and billing state** — Track plans, credit balances, usage, projects, shots, generation status, and payment-event processing in persistent storage. Keep the buyer identity and Stripe identifiers needed for future subscription and purchase reconciliation.

- [x] **Verified, idempotent Stripe fulfillment and billing history** — Grant subscription or purchased credits only after successful payment is confirmed by a signed Stripe webhook, with event deduplication to prevent duplicate entitlements. Persist completed and pending/cancelled purchase state and show payment history with date, amount, status, and purchased items.
