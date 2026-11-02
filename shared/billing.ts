export const FREE_TRIAL = {
  days: 7,
  credits: 10,
  maxDurationSeconds: 60,
  styleCount: 3,
} as const;

export const MAX_VIDEO_SECONDS = 120;
export const GEMINI_MIN_CLIP_SECONDS = 3;
export const GEMINI_MAX_CLIP_SECONDS = 10;
export const GEMINI_MAX_CONTINUATION_SECONDS = 40;
export const GEMINI_MAX_ATTEMPTS_PER_SEGMENT = 2;
export const CREDITS_PER_GENERATED_SECOND = 1;
// Conservative, rounded-up 720p estimate based on Google's published video-token rate.
export const GEMINI_VIDEO_USD_PER_SECOND = 0.102;
// Google's published TTS output price doubles on 2027-01-01; quote using the active UTC rate.
export const GEMINI_TTS_USD_PER_SECOND = Date.now() < Date.UTC(2027, 0, 1) ? 0.000225 : 0.00045;
export const LYRIA_SONG_USD_ESTIMATE = 0.08;
export const NARRATION_VOICES = ["Kore", "Puck", "Charon", "Fenrir"] as const;
export const MUSIC_STYLES = [
  { id: "cinematic-ambient", name: "Cinematic ambient", prompt: "warm cinematic ambient instrumental, restrained dynamics, spacious pads, no vocals" },
  { id: "bright-indie", name: "Bright indie", prompt: "bright indie instrumental with gentle guitar and light percussion, upbeat but unobtrusive, no vocals" },
  { id: "orchestral", name: "Gentle orchestral", prompt: "gentle orchestral instrumental, emotional strings and soft piano, no vocals" },
  { id: "minimal-electronic", name: "Minimal electronic", prompt: "minimal electronic instrumental with soft pulse and subtle texture, no vocals" },
] as const;

export function maximumRenderReservation(durationSeconds: number, attemptsPerSegment = GEMINI_MAX_ATTEMPTS_PER_SEGMENT) {
  return planRenderSegments(durationSeconds).length * GEMINI_MAX_CLIP_SECONDS
    * Math.max(1, Math.min(GEMINI_MAX_ATTEMPTS_PER_SEGMENT, Math.floor(attemptsPerSegment)))
    * CREDITS_PER_GENERATED_SECOND;
}

export function planRenderSegments(durationSeconds: number) {
  const total = Math.max(0, Math.floor(durationSeconds));
  if (!total) return [];
  let startSeconds = 0;
  const segments: Array<{ position: number; startSeconds: number; durationSeconds: number }> = [];
  while (startSeconds < total) {
    const duration = Math.min(GEMINI_MAX_CLIP_SECONDS, total - startSeconds);
    segments.push({ position: segments.length, startSeconds, durationSeconds: duration });
    startSeconds += duration;
  }
  return segments;
}

export function completedRenderCost(generatedSeconds: number) {
  return Math.ceil(generatedSeconds) * CREDITS_PER_GENERATED_SECOND;
}

export function maxAffordableRenderDurationSeconds(credits: number, hardCapSeconds: number, attemptsPerSegment = GEMINI_MAX_ATTEMPTS_PER_SEGMENT) {
  const safeCredits = Math.max(0, Math.floor(Number.isFinite(credits) ? credits : 0));
  const safeCap = Math.max(0, Math.min(MAX_VIDEO_SECONDS, Math.floor(Number.isFinite(hardCapSeconds) ? hardCapSeconds : 0)));
  const requestedAttempts = Number.isFinite(attemptsPerSegment) ? Math.floor(attemptsPerSegment) : 1;
  const safeAttempts = Math.max(1, Math.min(GEMINI_MAX_ATTEMPTS_PER_SEGMENT, requestedAttempts));
  const creditsPerFullSegment = GEMINI_MAX_CLIP_SECONDS * CREDITS_PER_GENERATED_SECOND * safeAttempts;
  return Math.min(safeCap, Math.floor(safeCredits / creditsPerFullSegment) * GEMINI_MAX_CLIP_SECONDS);
}

export function estimateGeminiVideoCostUsd(durationSeconds: number, attemptsPerSegment = GEMINI_MAX_ATTEMPTS_PER_SEGMENT) {
  const possibleOutputSeconds = maximumRenderReservation(durationSeconds, attemptsPerSegment);
  return Math.round(possibleOutputSeconds * GEMINI_VIDEO_USD_PER_SECOND * 100) / 100;
}

export function estimateGeminiProviderCostUsd(durationSeconds: number, narrationEnabled: boolean, musicEnabled: boolean, attemptsPerSegment = GEMINI_MAX_ATTEMPTS_PER_SEGMENT) {
  const total = estimateGeminiVideoCostUsd(durationSeconds, attemptsPerSegment)
    + (narrationEnabled ? durationSeconds * GEMINI_TTS_USD_PER_SECOND : 0)
    + (musicEnabled ? LYRIA_SONG_USD_ESTIMATE : 0);
  return Math.round(total * 100) / 100;
}

export const VISUAL_STYLES = [
  { id: "3d-toon", name: "3D Toon", label: "Soft light · expressive" },
  { id: "realistic", name: "Realistic", label: "Natural · cinematic" },
  { id: "claymation", name: "Claymation", label: "Handcrafted · playful" },
  { id: "anime", name: "Anime", label: "Graphic · dynamic" },
  { id: "watercolor", name: "Watercolor", label: "Soft · painterly" },
  { id: "stop-motion", name: "Stop motion", label: "Tactile · miniature" },
  { id: "cinematic", name: "Cinematic", label: "Moody · filmic" },
  { id: "dreamscape", name: "Dreamscape", label: "Surreal · luminous" },
] as const;

export const PLANS = {
  creator: {
    key: "creator",
    name: "Creator",
    priceCents: 1900,
    currency: "usd",
    credits: 120,
    maxDurationSeconds: 60,
    description: "For creators finding their visual voice.",
  },
  pro: {
    key: "pro",
    name: "Pro",
    priceCents: 4900,
    currency: "usd",
    credits: 400,
    maxDurationSeconds: 90,
    description: "For a steady stream of polished shorts.",
  },
  studio: {
    key: "studio",
    name: "Studio",
    priceCents: 9900,
    currency: "usd",
    credits: 700,
    maxDurationSeconds: 120,
    description: "For teams and high-volume storytelling.",
  },
} as const;

export const CREDIT_PACKS = {
  starter: { key: "starter", name: "Starter pack", priceCents: 900, currency: "usd", credits: 40 },
  creator: { key: "creator", name: "Creator pack", priceCents: 2900, currency: "usd", credits: 150 },
  studio: { key: "studio", name: "Studio pack", priceCents: 7900, currency: "usd", credits: 500 },
} as const;

export const SCRIPT_WORDS_PER_MINUTE = 150;

export function estimateNarrationDurationSeconds(script: string): number {
  const wordCount = script.trim().split(/\s+/).filter(Boolean).length;
  return wordCount ? Math.max(3, Math.ceil(wordCount * 60 / SCRIPT_WORDS_PER_MINUTE)) : 0;
}

export type PlanKey = keyof typeof PLANS;
export type CreditPackKey = keyof typeof CREDIT_PACKS;
export type VisualStyleId = (typeof VISUAL_STYLES)[number]["id"];
