# VEED integration strategy relevant to Reelcraft

**Research snapshot: 3 November 2026.** Evidence below is limited to VEED first-party product/help pages, the VEED-maintained n8n node repository, and n8n's marketplace listing. “Not found” means no substantiated public evidence was located in these sources, not proof that a capability cannot exist in a restricted, newer, or account-specific product.

## Evidence notes

### Import and asset library — native editor workflow plus file handoff

VEED’s help article documents local-device uploads to a workspace asset library or project, plus recording, AI-generated assets, stock media, and mobile device pickers. The workspace library makes uploaded assets reusable across projects in that workspace. On Android, the OS picker can expose Google Drive or other storage providers *if configured on the device*; the article does not document a first-party VEED–Google Drive connection. Uploading from a phone is a device-mediated file handoff, not a cloud-storage connector. Free accounts have a 1 GB per-file upload limit; paid plans have no per-file limit according to the article. [1]

**Classification:** native file upload/library; mobile OS file-picker handoff. No verified first-party cloud-drive sync/import connector.

### Export, download, and social distribution — download/share-sheet, not direct posting

VEED’s official sharing guide explicitly says external-platform posting (including YouTube, Facebook, Instagram, and TikTok) requires downloading the export and manually uploading it; its FAQ says VEED does not directly publish to external platforms. Export produces a downloadable MP4, while the download page also documents MP3 and GIF. On iOS, export opens the system share sheet so a user can choose Files, Photos, or another app. That is a handoff, not an in-app social-publishing integration. [2][3]

Export quality is plan-gated: Free 720p, Creator up to 1080p, and Pro/Studio/Enterprise up to 4K. These are quality limits, not a published export-count quota. The help pages say downloads are unlimited, but an export must be rendered again after project edits. [3][4]

The dashboard help article also documents “Resize for Social” for an already-exported project, but says it appears only after export. This is a platform-formatting utility, not proof of destination publishing or social account connection. [5]

**Classification:** file handoff; iOS share-sheet handoff; no native social posting verified.

### Cloud storage and hosting — VEED-hosted assets and links

VEED describes workspace Assets, project libraries, Brand Kits, and hosted share links. Sharing by VEED link allows viewing, access controls, and comments; embed code is offered, but the official sharing page says embed is unavailable on Free and included with Pro or higher. This is VEED-hosted sharing, not integration with an external cloud-storage provider. The upload article’s Android picker is device-level access only. [1][2]

**Classification:** native VEED workspace storage and hosted-link sharing; no verified Google Drive/Dropbox/OneDrive sync or first-party connector.

### Collaboration — native workspace sharing, invite-based editing and review

VEED’s help page says workspace collaborators get the same editing capabilities as the account holder and can access all projects; the cited page says there is no permission system for collaborator editing. Free, Creator, and Pro allow up to three editors, Studio up to five, and invited collaborators incur additional charges, including pending invitations. Project viewer invitations and link-based comments are separate sharing modes. [2][6]

Shared Brand Kits make fonts, colors, logos and other reusable assets available to the workspace; the Brand Kit help page says Free has none, Creator has one limited to fonts/colors, and Pro or higher supports multiple kits and all asset types. [7]

**Classification:** native workspace collaboration and asset sharing; plan- and paid-seat-caveated. No third-party collaboration marketplace connection established.

### Analytics — no substantiated integration located

The examined VEED official help/product pages document sharing, comments, export/download, and automation examples, but do not establish native analytics for views/engagement on external social destinations, nor an analytics connector or API. VEED’s n8n marketing article suggests feeding performance data back into workflows as an extension idea, not as a currently available VEED analytics integration. [2][8]

**Classification:** no verified analytics integration; performance-data feedback is a claimed/possible workflow suggestion only.

### Developer API — public, usage-priced API surface

VEED’s official API page presents an API key obtainable from the VEED dashboard, an SDK installable through npm/yarn/pnpm, and requests based on media URLs and parameters. It advertises image-to-video (Fabric 1.0), lip sync (Lip Sync 2.0), subtitles, green screen, and background removal. Pricing is usage-based with no subscription/minimum; rates are shown per second, minute, or 30 frames depending on endpoint. The page publishes example rates including Fabric 1.0 regular 480p at $0.08/second and 720p at $0.15/second, Lip Sync 2.0 standard at $0.07/second, and subtitle rates from $0.10/minute. This is explicit API pricing, not a free quota. The page does not publish a general request-rate or monthly quota in the fetched content. [9]

**Classification:** public API / SDK. Exact endpoint availability, account onboarding, and any approval or rate limits are not fully specified by the landing page; verify developer documentation before planning implementation.

### Partner and model ecosystem — first-party AI Playground and n8n node

VEED’s AI Playground help page says it is available on all plans and uses AI credits; per-generation cost depends on model and is shown before generation. Failed generations do not consume credits. Free-plan credits are available only in some regions, and where available free generations are limited to clips up to 12 seconds. Named text-to-video and image-to-video models include Google Veo variants, Seedance, Minimax, Pixverse, Kling, Luma, Lightricks, and Wan. Unused credits expire monthly on monthly plans or yearly on annual plans. The article states models are added regularly, so the listed roster is a snapshot, not a guaranteed permanent catalog. [10]

The VEED-maintained `n8n-nodes-veed` repository and n8n marketplace entry document an n8n community node for generating a talking-head video from image and audio via Fabric API. Repository setup requires n8n Community Nodes and a fal.ai account/API key, plus n8n 0.200.0+ and Node.js 22+; its current README labels the backend powered by fal.ai. The node exposes Fabric 1.0 and Fast, 480p/720p and aspect ratio controls. n8n identifies the node as created by VEED, partner-maintained, and verified. The repository includes sample workflows, but notes those examples are for local development/testing and not bundled in the published package; one advanced example calls Twitter/X posting through its own platform credentials. This does not override VEED’s support statement that the editor itself cannot publish directly to social platforms. [11][12]

There is an important access-path distinction: VEED’s current API landing page says to create a VEED API key and install its SDK, while the n8n node README specifies fal.ai credentials. Treat the n8n node as a distinct partner/API route and check its current setup documentation; do not assume VEED dashboard API keys authenticate it. Neither source establishes that all Playground models are callable through VEED’s public API. [9][11]

**Classification:** native in-product multi-model AI Playground; third-party app marketplace/community node for a specific API task; public API/SDK. No broad app marketplace catalog or comprehensive partner network was substantiated.

## Strategic pattern

VEED’s strongest documented integration posture is to keep creation, assets, review, brand resources, hosting and comments inside its own browser/workspace product; move finished social exports out through download/share-sheet for manual publishing; and expose narrower, usage-priced APIs for embedding selected AI video operations in developer workflows. A small automation bridge exists through a VEED-maintained n8n node, while its model ecosystem is surfaced as in-product AI credits rather than proven as a universal external model API.

## Practical implication for Reelcraft

For Reelcraft, the clearest contrast/opportunity is to make publishing an explicit product boundary: either offer genuine native account-connected posting with destination authentication and status feedback, or clearly label exports as file handoffs and optimize format, captions, and share-sheet flow without implying direct publishing. VEED’s workspace library, shared Brand Kits, review links/comments, multi-model choice with visible credit costs, and discrete usage-priced APIs are substantiated patterns worth benchmarking. To differentiate, Reelcraft could unify these creator operations while supplying an honest destination-level publish/analytics loop; however, direct posting and analytics should be treated as opportunities to validate against platform policies and implementation feasibility, not assumed wins over VEED.

## References

[1]: https://support.veed.io/en/articles/10657034-how-to-upload-video-audio-music-or-image-files "How to upload Video, Audio, Music, or Image files"
[2]: https://support.veed.io/en/articles/11029688-how-to-share-your-videos "How to share your videos"
[3]: https://support.veed.io/en/articles/10531489-how-to-download-your-project "How to Download your project"
[4]: https://support.veed.io/en/articles/10531327-how-to-export-your-project "How to Export your project"
[5]: https://support.veed.io/en/articles/11641509-how-veed-s-dashboard-works "How VEED's dashboard works"
[6]: https://support.veed.io/en/articles/10539434-how-to-add-a-collaborator "How to add a collaborator"
[7]: https://support.veed.io/en/articles/9616498-how-to-create-and-manage-brand-kits "How to create and manage Brand Kits"
[8]: https://www.veed.io/learn/veed-n8n-video-automation "How to Automate Video Production with VEED + n8n"
[9]: https://www.veed.io/api "Build with the most powerful video APIs"
[10]: https://support.veed.io/en/articles/11712887-how-to-use-veed-s-ai-playground "How to use VEED's AI Playground"
[11]: https://github.com/veedstudio/n8n-nodes-veed "veedstudio/n8n-nodes-veed"
[12]: https://n8n.io/integrations/veed-ai-video-api/ "VEED AI Video API integrations"
