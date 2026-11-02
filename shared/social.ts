export type SocialProviderId =
  | "instagram"
  | "facebook"
  | "tiktok"
  | "youtube"
  | "x"
  | "linkedin"
  | "pinterest"
  | "threads"
  | "snapchat";

export type SocialCapabilityStatus = "limited" | "conditional";

export interface SocialSource {
  label: string;
  url: string;
}

export interface SocialProviderCapability {
  id: SocialProviderId;
  name: string;
  destination: string;
  status: SocialCapabilityStatus;
  durationNote: string;
  approvalNote: string;
  sources: SocialSource[];
}

/**
 * Capability references are descriptive, not a statement that this app is connected,
 * approved, or currently able to publish. Integrations must verify the account and
 * every listed access gate before including a provider in connectedProviders.
 */
export const SOCIAL_PROVIDER_CAPABILITIES: SocialProviderCapability[] = [
  {
    id: "instagram",
    name: "Instagram",
    destination: "Reels",
    status: "limited",
    durationNote: "Up to 120 seconds. Eligibility can still depend on account and API rules.",
    approvalNote:
      "Meta app review and Advanced Access are required for people outside app roles. Instagram professional account and any applicable Page authorization are also required.",
    sources: [
      {
        label: "Instagram Platform content publishing guide",
        url: "https://developers.facebook.com/documentation/instagram-platform/content-publishing/",
      },
    ],
  },
  {
    id: "facebook",
    name: "Facebook",
    destination: "Reels",
    status: "limited",
    durationNote: "API-published Page Reels support 3–90 seconds (maximum 90 seconds).",
    approvalNote:
      "Publishing is to Facebook Pages, not personal profiles. The user must have the Page content task and grant the required permissions; Meta app review/Advanced Access is required for people outside app roles.",
    sources: [
      {
        label: "Meta Reels Publishing API guide",
        url: "https://developers.facebook.com/documentation/video-api/guides/reels-publishing/",
      },
    ],
  },
  {
    id: "tiktok",
    name: "TikTok",
    destination: "Video post",
    status: "conditional",
    durationNote:
      "Check the selected creator's returned max_video_post_duration_sec at runtime; account limits vary. Do not treat a generic API ceiling as the creator's limit.",
    approvalNote:
      "Public direct posting requires an audited client with approved video.publish access. Unaudited clients are restricted to private viewing; creator consent and privacy options must be honored.",
    sources: [
      {
        label: "TikTok Direct Post reference",
        url: "https://developers.tiktok.com/doc/content-posting-api-reference-direct-post",
      },
      {
        label: "TikTok creator information query reference",
        url: "https://developers.tiktok.com/doc/content-posting-api-reference-query-creator-info",
      },
    ],
  },
  {
    id: "youtube",
    name: "YouTube",
    destination: "Shorts",
    status: "limited",
    durationNote:
      "Up to 180 seconds for square or vertical videos classified as Shorts. No additional codec or aspect rule is inferred here.",
    approvalNote:
      "For API projects created after July 28, 2020, uploaded videos remain private until the project passes the YouTube API compliance audit. A compliant project and authorized channel are still required.",
    sources: [
      {
        label: "YouTube Help: Understand three-minute Shorts",
        url: "https://support.google.com/youtube/answer/15424877?hl=en",
      },
      {
        label: "YouTube API Services compliance audit",
        url: "https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits",
      },
    ],
  },
  {
    id: "x",
    name: "X",
    destination: "Video post",
    status: "limited",
    durationNote:
      "Up to 120 seconds fits within the default 20-minute cap; eligibility can differ by account or product access.",
    approvalNote:
      "Requires a developer app and user-authorized OAuth for posting. X API usage is pay-per-use; confirm current media and request costs before use.",
    sources: [
      {
        label: "X API introduction and pay-per-use pricing",
        url: "https://docs.x.com/x-api/introduction",
      },
      {
        label: "X API media upload documentation",
        url: "https://docs.x.com/x-api/media/introduction",
      },
    ],
  },
  {
    id: "linkedin",
    name: "LinkedIn",
    destination: "Video post",
    status: "conditional",
    durationNote: "Video posts support up to 30 minutes, subject to API media validation.",
    approvalNote:
      "Organization/Page posting requires approved Community Management API access and an authorized member with the appropriate organization role.",
    sources: [
      {
        label: "LinkedIn Community Management API access and review",
        url: "https://developer.linkedin.com/product-catalog/marketing/community-management-api",
      },
      {
        label: "LinkedIn video posts API reference",
        url: "https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api?view=li-lms-2026-09",
      },
    ],
  },
  {
    id: "pinterest",
    name: "Pinterest",
    destination: "Video Pin",
    status: "limited",
    durationNote: "Vertical video Pins: up to 120 seconds. Verify media validation for the selected endpoint.",
    approvalNote:
      "Trial access is sandbox-only: created Pins are visible only to their creator. Standard access approval is required for production visibility.",
    sources: [
      {
        label: "Pinterest API access tiers and Trial sandbox visibility",
        url: "https://developers.pinterest.com/docs/getting-started/access-tiers/",
      },
      {
        label: "Pinterest video Pin creation endpoint",
        url: "https://developers.pinterest.com/docs/api/v5/pins-create/",
      },
    ],
  },
  {
    id: "threads",
    name: "Threads",
    destination: "Video post",
    status: "limited",
    durationNote: "Up to 300 seconds. Confirm eligibility against the connected account and current API rules.",
    approvalNote:
      "Without Advanced Access approval for threads_content_publish, posting is limited to Threads testers on the app.",
    sources: [
      {
        label: "Threads API posts and publishing permissions",
        url: "https://developers.facebook.com/documentation/threads/posts",
      },
    ],
  },
  {
    id: "snapchat",
    name: "Snapchat",
    destination: "Spotlight / Story",
    status: "conditional",
    durationNote: "Up to 60 seconds. Confirm that the selected destination accepts the submitted video.",
    approvalNote:
      "Publishing access is allowlist-only and must be confirmed by the integration/provider for the exact account. No public-post availability is implied.",
    sources: [
      {
        label: "Snap for Developers Ads API overview",
        url: "https://developers.snap.com/marketing-api/Ads-API/introduction",
      },
    ],
  },
];

export const getSocialProviderCapability = (id: SocialProviderId) =>
  SOCIAL_PROVIDER_CAPABILITIES.find((provider) => provider.id === id);
