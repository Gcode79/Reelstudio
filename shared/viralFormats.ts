export type Platform = "TikTok" | "Instagram Reels" | "YouTube Shorts";

export interface FormatPattern {
  id: string;
  name: string;
  description: string;
  steps: string[];
  platforms: Platform[];
  durationSeconds: { min: number; max: number };
  sourceUrl: string;
}

const tiktok = "https://ads.tiktok.com/business/en-US/blog/creative-best-practices-top-performing-ads";
const reels = "https://creators.facebook.com/reels-best-practices-tips-tricks/";
const shorts = "https://blog.youtube/creator-and-artist-stories/your-guide-to-getting-started-with-youtube-shorts/";
const all: Platform[] = ["TikTok", "Instagram Reels", "YouTube Shorts"];

/** Documented creative structures, not predictions of reach or performance. */
export const VIRAL_FORMATS: FormatPattern[] = [
  { id: "hook-body-close", name: "Hook → body → close", description: "A clear opening, focused middle, and deliberate finish.", steps: ["Open on the most compelling question, image, or claim", "Deliver one focused idea with visual progression", "Close with the takeaway or a direct next step"], platforms: all, durationSeconds: { min: 15, max: 45 }, sourceUrl: tiktok },
  { id: "relatable-pov", name: "Relatable POV", description: "A recognizable audience moment told from a specific point of view.", steps: ["Name or show a familiar situation immediately", "Escalate the small tension with concrete details", "Resolve it with recognition, relief, or humor"], platforms: all, durationSeconds: { min: 10, max: 35 }, sourceUrl: reels },
  { id: "reveal-twist", name: "Reveal / punchline / twist", description: "Build anticipation toward a satisfying visual or narrative turn.", steps: ["Plant a question or expectation", "Add just enough context to build anticipation", "Land the reveal, punchline, or reversal clearly"], platforms: all, durationSeconds: { min: 10, max: 40 }, sourceUrl: shorts },
  { id: "trend-niche-spin", name: "Niche spin on a trend", description: "Adapt a recognizable trend mechanic to a relevant niche idea; no live trend discovery is implied.", steps: ["Use a trend structure or audio you have independently verified", "Translate its premise into a niche-specific situation", "Make the payoff understandable without relying on the trend alone"], platforms: all, durationSeconds: { min: 10, max: 30 }, sourceUrl: tiktok },
  { id: "quick-tutorial", name: "Quick tutorial", description: "A compact demonstration that makes one useful outcome easy to follow.", steps: ["State the result or problem up front", "Show a small sequence of actionable steps", "Reveal the result and invite a relevant next action"], platforms: all, durationSeconds: { min: 20, max: 60 }, sourceUrl: shorts },
  { id: "behind-the-scenes", name: "Behind the scenes", description: "Show process, people, or decisions that are usually out of frame.", steps: ["Set context with a candid moment or question", "Show a few meaningful process details", "Finish with the finished result or a human detail"], platforms: all, durationSeconds: { min: 15, max: 45 }, sourceUrl: reels },
  { id: "multi-segment-story", name: "Multi-segment story", description: "A short narrative told through a sequence of distinct visual beats.", steps: ["Establish character, goal, or situation", "Progress through two or three changing beats", "Resolve the story with a clear payoff"], platforms: all, durationSeconds: { min: 20, max: 60 }, sourceUrl: shorts },
];

export function getFormatById(id: string): FormatPattern | undefined {
  return VIRAL_FORMATS.find(format => format.id === id);
}
