# Kapwing — integration strategy evidence notes

**Scope:** Official Kapwing product/help/developer-style documentation and the partner platform’s official help documentation, reviewed 3 Nov 2026. No accounts or integrations were connected and no uploads or paid API calls were initiated.

## Evidence and patterns

### Import: flexible intake, with one clearly native partner connection

Kapwing’s official upload guide documents local file upload, drag-and-drop, media-library/workspace upload, project file reuse, and URL-based import. It says URLs must be public or shareable and that pasted-link extraction may intermittently fail when third-party sites change their formats. Its current published general upload caps are 250 MB per file for Free and 6 GB for paid plans; videos over two hours cannot be processed. Free exports are limited to 720p, paid to 1080p per this guide. These limits are distinct from MCP’s separately stated uploader limits. [1]

Vimeo is a stronger, native account connection rather than simple link handoff: Vimeo’s official guide says users authorize Kapwing, browse/search their Vimeo teams/folders in Kapwing’s Add Media flow, and import selected videos into a project. The reverse flow publishes from Kapwing’s Share export panel into a selected Vimeo team/folder with privacy settings. Vimeo says its side of the feature is included with all Vimeo plans, but explicitly says a paid Kapwing plan is required. [2] Kapwing’s own Partnerships page also describes import by pasted link or Vimeo-folder browsing and publishing back to Vimeo Workspace. [3]

The upload guide’s statement that Add Media can use “files directly from Google” is not enough to establish a full Google Drive account integration or bidirectional cloud connection. No such capability is claimed here. [1]

### Export and social publishing: direct posting plus ordinary file handoff

Kapwing’s “Share to Socials” help page documents direct in-product authorization and posting to TikTok, YouTube, YouTube Shorts, and Facebook. The creator exports first, then selects Share to socials, authorizes the relevant account, configures metadata/settings, and explicitly clicks “Post my project.” It says publishing is not automatic and always requires confirmation. [4] This is direct posting, not merely downloading or invoking a phone share sheet.

Platform qualifications: Facebook posting is limited to Pages, not personal profiles; the help page directs personal-profile users to download and upload manually. YouTube Shorts does not offer custom thumbnails through this flow. The article says available choices can depend on video duration/aspect ratio for YouTube/Shorts and duration for TikTok. It identifies no plan restriction on the social-sharing feature, so do not infer one. [4]

Kapwing separately supports standard rendered export/download (including MCP retrieval of exported MP4s). That is a file handoff, not a social integration. [5] [6]

### Collaboration and workspace/cloud model

Kapwing’s Teams documentation describes cloud workspaces, shared project/folder access, real-time co-editing, comments anchored to video timestamps, link sharing, shared Brand Kit assets, and templates. This is native collaboration inside Kapwing, rather than integration with an external DAM or review platform. [7]

Kapwing’s MCP help suggests a user-created automation can pull recent Kapwing exports and push them into Air, Dropbox, or Google Drive, but this is described as a workflow/use case, not a native cloud-storage connector. The same help says MCP assets are stored in Kapwing’s Media Library and count against storage. Treat this as a claimed automation pattern requiring an agent/automation setup, not turnkey sync. [5]

### Developer and agent ecosystem

Kapwing currently states on its MCP product page that it has no developer API or SDK; MCP is a conversationally wrapped API intended for AI agents and requires no integration code. MCP uses per-user OAuth tied to the user’s Kapwing account and permissions, not org-wide service credentials. The product page claims availability on Free, paid, and team plans; actions use the workspace credits and no separate MCP fee is charged. [6]

There is an official-documentation discrepancy: the detailed help article says MCP is in beta for a small group of trusted testers, currently Business and Enterprise customers who requested access; it says Kapwing is still evaluating broader Pro/Business/Enterprise availability. It also says AI edits consume workspace AI credits at normal rates, uploaded files contribute to storage, limits match the site, supported uploads are 5 GB via uploader and 500 MB by URL, and current functions/limitations include recent-project search limited to five, no video generation, no multi-asset editing, no project renaming or brand kit access. [5] Since the product page makes a newer/broader claim, public availability is uncertain; confirm in product before relying on it.

Official help describes Slack as an app workflow for collaborative editing and generative media from Slack threads; connecting a workspace, sending materials/prompts, approving AI-credit expense, and receiving a Kapwing result link are documented. However, that same article says Slack’s official app approval is pending and marketplace publication was a future goal. This supports a Slack integration/workflow claim, but not a confirmed public Slack Marketplace listing. [8]

The Partnerships page presents Vimeo as a partner and invites partnership opportunities involving plugins/integrations, but does not establish an open partner marketplace or self-serve developer program. [3]

### Models / AI ecosystem

The Slack help article claims users can call generative models including Seedance 2.5, GPT Image 2, and MiniMax H3 within Slack-based Kapwing workflows, with usage consuming existing workspace AI credits. It does not establish that these models are available as public APIs to Reelcraft or as a partner marketplace. [8] The MCP materials document built-in Kapwing editing/localization operations (subtitles, translations, dubbing) and account/workspace interactions, not a general model-provider API surface. [5] [6]

## Strategic read

Kapwing’s evidenced pattern is to keep editing and team collaboration centered in its cloud workspace, then reduce workflow friction through a small number of high-value native endpoints (Vimeo in both directions and direct social publishing), plus conversational agent surfaces (MCP and Slack). Broad file/link ingestion and downloads remain the practical fallback. Its documentation does not substantiate a public general-purpose API/SDK, open integration catalog, native Drive/Dropbox sync, or analytics integrations. For Reelcraft, the product implication is to prioritize a reliable export/file-handoff baseline, then selective native publishing/storage connectors with explicit account authorization and metadata controls; an agent connector can complement but not replace a documented public API if external developers need stable programmatic access. Treat Kapwing MCP availability as uncertain until verified because its first-party pages conflict.

## References

[1]: https://www.kapwing.com/help/upload/ "How to Upload Content onto Kapwing"
[2]: https://help.vimeo.com/hc/en-us/articles/35492406727569-How-to-use-the-Kapwing-integration-with-my-Vimeo-account "How to use the Kapwing integration with my Vimeo account"
[3]: https://www.kapwing.com/partnerships "Partnerships"
[4]: https://www.kapwing.com/help/share-to-socials-from-kapwing/ "Sharing to Social Media from Kapwing"
[5]: https://www.kapwing.com/help/about-the-kapwing-mcp/ "About the Kapwing MCP"
[6]: https://www.kapwing.com/mcp "Kapwing MCP"
[7]: https://www.kapwing.com/help/getting-started-with-teams/ "Getting Started with Kapwing for Teams"
[8]: https://www.kapwing.com/help/kapwing-slack-app/ "Kapwing + Slack App"
