# Gemini provider validation

**Checked:** 2026-11-01. This is a read-only integration check; no video, speech, or music generation request was made.

## Model availability and request contracts

A GET request to the configured key's Google Gemini API model catalog returned HTTP 200. The catalog included `models/gemini-omni-1.1-flash`, `models/gemini-3.8-flash-tts`, `models/lyria-3.5`, and `models/gemini-3.8-flash`; each was listed with `generateContent` support. This confirms the model IDs are visible to the configured key, but it does not prove quota, billing eligibility, or a successful billable render.

Google's current Gemini Omni documentation describes video generation through the Interactions API, with `gemini-omni-1.1-flash`, optional `response_format` video settings, portrait `9:16`, `720p` output, and URI delivery/file-state polling. Google's TTS guide documents `gemini-3.8-flash-tts`, `speech_metadata`, `generation_config.speech_config`, and audio output. Lyria's guide documents `lyria-3.5` through the Interactions API and audio output. The adapter uses these server-side APIs and extracts returned output from interaction steps.

- [Gemini Omni video generation](https://ai.google.dev/gemini-api/docs/omni)
- [Interactions API overview](https://ai.google.dev/gemini-api/docs/interactions-overview)
- [Gemini speech generation](https://ai.google.dev/gemini-api/docs/speech-generation)
- [Lyria music generation](https://ai.google.dev/gemini-api/docs/music-generation)
- [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing)

## Cost-estimate assumptions

Google's published pricing page describes Gemini Omni video output at $17.50 per million output tokens, with a 720p rate of 5,792 tokens per second and an approximate effective price of $0.10 per second. Reelcraft uses a conservative $0.102 per-second quote factor and labels it an estimate.

The published Gemini 3.8 Flash TTS audio-output estimate is $0.00225 per 10 seconds through 2026-12-31 and $0.0045 per 10 seconds from 2027-01-01. Reelcraft switches its estimate on that UTC date. Lyria 3.5 is listed at $0.08 per full-song request. These estimates exclude possible pricing changes, variance in actual model output, and any provider-side billing detail that differs from the public schedule. The configured Google account is billed directly for provider usage, separate from Reelcraft credits.

## Validation boundary

The catalog and documentation checks do not exercise a media-generation request. A real render may consume provider spend even if later rendering/assembly fails, so the application requires an explicit in-product review and confirmation of its estimate and data-transfer note. Do not run a real render as a deployment smoke test; arrange a user-approved canary render only after production credentials, quota, storage, and credit settlement are ready.
