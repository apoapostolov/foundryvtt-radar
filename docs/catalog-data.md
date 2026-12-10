# How catalog data is collected

Foundry Sonar reads the public package directory at `foundryvtt.com`. The site has no public JSON API, so the collector fetches the HTML listing and detail pages and parses them. A layout change on that site can break collection until the parser is repaired.

## Snapshots

A snapshot writes the parsed packages to SQLite at `.data/radar.sqlite`. The collector runs every 180 minutes by default, records each snapshot with its counts, and diffs the new snapshot against the previous one. Set the catalog sync interval to 0 to turn scheduled collection off. New arrivals, version changes and packages that disappeared are derived from that diff.

The first real snapshot held 6,761 packages: 6,224 modules, 533 systems and 4 worlds.

`npm run sync` runs one snapshot in the foreground and prints the result as JSON. The API also accepts a snapshot request at `POST /api/sync`, which is what the UI's **Sync now** button uses. While a sync runs, the UI reads the last completed snapshot.

## Discovery score

Packages are ranked by a discovery score. It combines update recency with a boost for first appearance, a boost for a version change, a boost for packages you watch and a smaller boost for packages you have marked installed. New arrivals use a 72-hour window and version changes use a 168-hour window by default.

The score also boosts packages mentioned in a recent Patreon post. It is a ranking aid for the local catalog and is not a measure of package quality or compatibility.

## Capability data

The detail panel prefers manifest data when it has been fetched: Foundry version range, verified version, declared dependencies and protection status. Catalog detail pages supply a version range, supported game systems and a purchase link when no manifest is available. Missing metadata stays unknown rather than being reported as incompatible.

## Patreon posts

Enter the Patreon client ID, client secret, and redirect URI in the Services panel, then use Connect Patreon to start OAuth. Sonar then reads posts from the creator campaigns available to the connected account. Posts keep their publication time and body text, so linked packages can be sorted by post time and the Patreon Post tab can show the creator's words. Recent posts come from the campaign posts endpoint used by Patreon's own site. The public creator page supplies tier data and one featured post as a fallback. Each sync walks a small, capped number of pages and stops once a page contains no new post IDs, so it adds recent posts without repeatedly walking old history. Posts are cached permanently. Re-syncing adds new posts and preserves the stored body and classification of older ones. Tokens stay in the local SQLite file and are never returned by the API.

Cached posts are scanned for `.json` manifests, `.zip` archives, and attachment URLs. Manifests are parsed when accessible. Archives are inspected for `module.json` or `system.json` and parsed when present. The post hover card offers an Install action for readable manifests and archives, using a catalog package when one matches or installing directly from the artifact URL otherwise. Files that cannot be inspected get a download action instead. The Scan files button rescans cached posts without fetching new posts from Patreon, and the Posts page loads cached rows in batches.

The sidebar has separate Patreon creators and Patreon posts pages. Creators shows creator cards or a table with cached hero images, post counts, and links. Selecting a creator opens a drawer with the hero image, description, membership tiers, discovered products, and cached post links in newest-first order. Tier names, prices, currency, images, and benefit text come from the creator page and are cached locally. Posts shows the cached post history with announcement classification, content type, content name, and version when the default AI provider can identify them. A sync returns after creator metadata is updated. Post pages then continue in the background at a gentle pace, and the Posts page shows progress until the pass finishes. The Identify posts button classifies posts one time. When both automations are on, a completed post sync runs identification first and then product discovery, followed by artifact scanning. Cache settings control mod metadata and images, Patreon metadata and images, and the cache period. Aged detail, preview, and image cache entries are pruned on a schedule; a cache period of 0 keeps them indefinitely.

Discover products runs a background AI pass over cached posts only. It groups product mentions by creator and records the name, type, version, last mention, and the post that best describes the product. Public and unlocked posts include body text. Locked posts use title-only evidence. The creator drawer shows these products above the latest posts. Both Patreon headers have search fields. Posts loads 50 rows at a time and offers a button for the next batch.

## Store feed

Sonar reads the public Foundry Store static catalog and visits each product page for price, source description, marketplace update date, publish date, rating, Foundry version range and screenshots. The catalog is ingested up to a default cap of 100,000 products. Product-page lookups run in asynchronous batches of 500 with bounded concurrency, so a much larger catalog can be filled over time without a fixed 300-item feed. Metadata is cached for 30 days by default. A repeat sync checks only new products and entries whose cache expired; failed lookups retry after one hour. Set `RADAR_STORE_METADATA_TTL_DAYS` to change the cache lifetime. The **Feed source** selector on the main catalog page merges public and store rows by default, and can show either feed alone. Store rows use a gold **Store** chip with a dollar sign and show their price on cards and in tables. The product drawer Install button resolves a store product to its matching public Foundry package and installs it through the same CLI-backed installer used by catalog rows. Protected store products without a public package show an access message.

The **Store feed** page has its own card and table switcher, sorts by update date by default, loads products in 300-item pages, and opens thumbnails in the darkroom view. Its detail drawer shows the source description and product screenshots without an AI summary.

## AI summaries

The **AI** header button opens the provider list. A provider needs a name, an OpenAI-compatible base URL and a model. Four credential modes are available: an API key stored locally, an OAuth bearer token stored locally, an environment-backed key, and no key for local models. Stored credentials stay in `.data/radar.sqlite` and are never returned by the API.

Three OAuth presets start a browser login instead of asking for a token. Codex and Grok use the device-code grant: Sonar shows the short user code with a copy button, opens the approval page, and polls the token endpoint until approval completes. Claude uses browser PKCE: Sonar opens the approval page and finishes when you paste the callback code it displays. The resulting access and refresh tokens are stored in the local database and never returned by the API. Codex calls the Responses endpoint as server-sent events, Claude calls the Anthropic Messages API with `anthropic-beta: oauth-2025-04-20` instead of an x-api-key, and Grok calls the xAI chat completions route.

The OpenCode Go preset reads `OPENCODE_GO_API_KEY` and `OPENCODE_GO_BASE_URL` from the service environment or `HERMES_HOME/.env`, and sends an `x-opencode-session` header generated when the provider is saved. OpenCode Zen reads `OPENCODE_ZEN_API_KEY`, falling back to `OPENCODE_GO_API_KEY`. Free Zen models can return HTTP 429 when their allowance is exhausted, which is a provider limit rather than a Sonar error. Each provider can be tested with a one-word request before use.

Generating a summary sends only the facts already stored for that package: catalog fields, description, capability data, declared systems, source description and a linked Patreon post title. The model writes a short grounded description, which Sonar caches by a hash of those facts. When a cached summary exists it replaces the raw source description in the hover card and detail drawer. Refreshing asks the model again.

## Activity feed review

Activity entries with a GitHub release or a Patreon post show **What's New**. The drawer shows the project hero, the version range, and links to the release, changelog, or creator post. Its tabs cover What's new, Release notes, and Changelog.

With an AI provider connected, Sonar asks the provider to turn the release notes and changelog into a plain-language note about what changed for players and game masters. When those sources give little detail, the drawer offers **Compare commits between versions**. That sends the commit titles between the two versions to the provider and builds a short description. Without a provider, the release notes and changelog tabs stay available.

The package drawer uses the same tab style. Description is the first tab when the package has an AI summary or source description. GitHub and GitLab projects add Release Notes and Changelog tabs, which Sonar reads from the project release API and changelog file. Foundry Store products add Product Update from their most recent stored product description. Patreon-linked products add Patreon Post from the body text of the post that provides the product.

## Images and media

Grid view uses hero images cached on disk. Per-package media comes from the Foundry catalog article, GitHub README files and Patreon pages; it appears in the table preview and the detail panel. The Product media view is separate and shows the artwork shipped in this repository. When no image is available, a card uses a designed fallback. Catalog images are cached on first use, so browsing later snapshots does not refetch them.
