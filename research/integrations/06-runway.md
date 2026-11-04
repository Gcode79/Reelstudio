# Runway integration strategy — evidence notes

**Scope:** Runway as a generative-video production platform and model/API ecosystem. This review covers official Runway product/help/developer material and Apple’s official App Store listing. It treats explicit documented capabilities as evidence, not as proof of a broader integration relationship. No services were connected and no uploads or paid API calls were made.

## Findings

### Import and export: assets are a platform-native library; external interchange is primarily file handoff

Runway’s Assets area stores uploaded media and generated outputs. Supported entry paths documented include loading an image in a model and dragging files into Assets. Project-based asset storage, folders, Recents, and Favorites provide organization inside Runway. Assets default to private; sharing outside the workspace requires changing permissions. This is a native Runway asset layer, not evidence of a direct connection to Reelcraft or third-party cloud drives. [1]

Runway documents an explicit file handoff: select assets and download them, individually or in batches; batch downloads are compressed as a ZIP to the user’s computer. Shared asset links let recipients view and download an asset. Those links can also expose generation details (such as prompts and input media), so they are not equivalent to a blind delivery link. [2] [3]

The official After Effects plugin provides deeper host-app integration: users can generate/edit within After Effects, use selected composition layers as inputs without manually exporting, browse a Runway generations feed, and import completed outputs into the active comp/project. The same installer supports Premiere Pro, according to the help article. This is a native creative-app plugin integration, not merely a downloadable file workflow. The plugin is free to install, but generation spends the account’s paid-plan credits; Free-plan users can sign in but are prompted to upgrade to generate. The help page does not document a requirement for an Adobe marketplace review or specify regional availability. [4]

### Collaboration and repeatable workflows: native workspace sharing, with account/plan limits

Runway’s Projects can share generations with workspace/project members by default; ordinary assets otherwise remain private unless deliberately shared. The plan guide says adding collaborators requires Team or higher. It describes Team as including multiple seats, shared comments, more projects, and brand kits. [1] [5]

The Workflows feature is a native node-based pipeline builder: it accepts uploaded text/media, chains generation/editing nodes, includes media utilities such as stitching/reframing, and supports reusable templates and reruns. Workflows can be shared within a workspace; a link can be set to “Anyone with the link,” but recipients must have a Runway account. Only input assets are shared through a workflow link, not node-output assets. For Enterprise, link sharing is conditional on public sharing being enabled for the workspace/project; project-specific workflow sharing is described for Enterprise members. These are documented Runway sharing controls, not external workflow marketplace integrations. [6]

### Social publishing and analytics: no substantiated native direct-posting connection found

The inspected official materials document downloads, shareable Runway asset URLs, and mobile/desktop account sync, but do not establish direct in-app posting to TikTok, Instagram, YouTube, or another social platform. Consequently, classify social delivery as **file handoff/share-link workflow**, not native social publishing. An asset share link grants viewing/downloading, not publication to a social account. No first-party documentation located here establishes social post scheduling, account connection, or post-performance analytics. Absence in the reviewed sources is not proof that no such feature exists elsewhere; mark direct publishing and social analytics **unverified**. [2] [3] [7]

### Developer/API strategy: public, paid, model-agnostic API with model routing

Runway Dev publicly documents APIs for bringing its models into third-party apps, products, platforms, and websites. Official docs provide JavaScript and Python SDK examples for asynchronous generation tasks, with task output URLs. The go-live checklist describes API keys, usage monitoring, moderation, and operational handling, indicating a developer integration surface rather than an informal workflow claim. [8] [9]

The API also offers Model Routers, reusable configurations keyed by a stable config ID. A caller can prioritize cost, latency, or quality; the router filters models by enabled status/capability/price cap, selects a model, and reports the selected model and cost in the response. This is a particularly relevant ecosystem strategy: model choice can be abstracted behind a stable integration rather than hard-coded to one provider model. New models can become eligible automatically, subject to router settings. [10]

API use is metered: the pricing guide states developer credits cost $0.01 each, and model-specific generation rates vary; router calls are billed at the selected model’s standard rate. Do not infer a free API allocation from the consumer Free plan—these are distinct products, and the developer docs require creating an account and buying credits. Developer projects have per-model/project concurrency, daily-generation, and monthly-spend ceilings. Tier progression depends on spend/credit purchases; higher/custom limits require an exception request or enterprise arrangement. There is no maximum requests-per-minute limit while within daily-generation limits, but daily quota and concurrency still apply. The published API price/limits are mutable; consult the linked live docs before budgeting. [11] [12]

### Partner and model ecosystem: multi-model access is native to Runway; enterprise controls apply

Runway’s plan guide says Pro and higher include access to every model, while its help documentation separately describes third-party models and allows Enterprise administrators to enable/disable individual models for an organization or workspace. This supports a native, curated multi-model catalog with enterprise policy controls. It does not by itself prove a formal commercial partnership, nor any API access parity across plans. The App Store listing similarly promotes multiple models in one app, but is marketing copy and does not enumerate integration terms. [5] [13]

### Marketplace and mobile

The official Apple App Store listing shows a Runway iPhone app, described as free to download with in-app purchases, and claims that an existing user’s work syncs automatically between phone and computer. That is first-party account-level cross-device synchronization, not an external app marketplace integration or evidence of social publishing. The listing is specific to the U.S. storefront and compatible-device details; availability and in-app purchase options may vary by storefront/device/account. [7]

## Practical implications for Reelcraft

Runway’s strongest integration pattern is a **two-sided extensibility strategy**: native integrations that keep creatives inside their existing production workflow (notably Adobe panels, shared Projects, and Workflows), plus a metered public API that lets other products embed generation and route among models. Reelcraft can differentiate by treating generation as one stage in an end-to-end short-video studio: make imports, editable project context, team review, export, and actual social publishing explicit, while offering an API-friendly generation layer and transparent per-model cost/quota handling. For any claimed social connection, clearly label whether it is a native account connection, a download/share-sheet handoff, or merely an intended workflow. Runway’s evidence does not justify claiming native social posting or post analytics.

## Caveats

- “Integration” has multiple meanings here. The Adobe plugin is a native host-app integration; API is public developer access; asset URLs and downloads are sharing/file handoff; Runway Workflows and Projects are internal platform collaboration, not external app connections.
- The inspected official documentation does not substantiate a Google Drive, Dropbox, Frame.io, social-network publishing, or social analytics connection. Do not infer these from common production practices or the app description.
- Consumer-plan inclusions, credits, eligible models, and API pricing/quota limits change over time. The cited plan guide carries a Nov. 2026 change notice for Unlimited-to-Max. Confirm live plan and developer portal terms before product or cost decisions.
- Public availability is supported for the developer docs and listed App Store app, but the docs do not state global API availability or every model’s regional availability. The plugin article specifies macOS/Windows host requirements but does not give regional restrictions.
- This review makes no claim about unindexed/undocumented features, actual API quality/uptime, commercial terms with underlying model providers, or private enterprise integrations.

## References

[1]: https://help.runwayml.com/hc/en-us/articles/4408611980563-Managing-assets "Managing assets"
[2]: https://help.runwayml.com/hc/en-us/articles/18406706187283-Batch-downloading-exports-assets "Batch downloading exports and assets"
[3]: https://help.runwayml.com/hc/en-us/articles/25562277393427-How-to-share-an-asset "How to share an asset"
[4]: https://help.runwayml.com/hc/en-us/articles/55121465037075-Using-Runway-Plugins-in-Adobe-After-Effects "Using Runway Plugins in Adobe After Effects"
[5]: https://help.runwayml.com/hc/en-us/articles/21664961171475-Which-plan-is-right-for-me "Which plan is right for me"
[6]: https://help.runwayml.com/hc/en-us/articles/45763528999699-Introduction-to-Workflows "Introduction to Workflows"
[7]: https://apps.apple.com/us/app/runway-ai-image-video/id1665024375 "Runway AI Image and Video on the Apple App Store"
[8]: https://docs.dev.runwayml.com/ "Runway Dev API Documentation"
[9]: https://docs.dev.runwayml.com/guides/go-live/ "Production Launch Checklist"
[10]: https://docs.dev.runwayml.com/model-routers/ "Model Routers"
[11]: https://docs.dev.runwayml.com/guides/pricing/ "API Pricing and Costs"
[12]: https://docs.dev.runwayml.com/usage/tiers/ "API Usage Tiers and Limits"
[13]: https://help.runwayml.com/hc/en-us/articles/49237697417875-Enabling-Disabling-Third-Party-Models "Enabling and Disabling Third-Party Models"
