export const FREE_TRIAL = {
  days: 7,
  credits: 10,
  maxDurationSeconds: 60,
  styleCount: 3,
} as const;

export const MAX_VIDEO_SECONDS = 120;
export const CREDIT_SECONDS = 60;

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
    description: "For creators finding their visual voice.",
  },
  pro: {
    key: "pro",
    name: "Pro",
    priceCents: 4900,
    currency: "usd",
    credits: 400,
    description: "For a steady stream of polished shorts.",
  },
  studio: {
    key: "studio",
    name: "Studio",
    priceCents: 9900,
    currency: "usd",
    credits: 1000,
    description: "For teams and high-volume storytelling.",
  },
} as const;

export const CREDIT_PACKS = {
  starter: { key: "starter", name: "Starter pack", priceCents: 900, currency: "usd", credits: 40 },
  creator: { key: "creator", name: "Creator pack", priceCents: 2900, currency: "usd", credits: 150 },
  studio: { key: "studio", name: "Studio pack", priceCents: 7900, currency: "usd", credits: 500 },
} as const;

export type PlanKey = keyof typeof PLANS;
export type CreditPackKey = keyof typeof CREDIT_PACKS;
export type VisualStyleId = (typeof VISUAL_STYLES)[number]["id"];
