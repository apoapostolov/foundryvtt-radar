# Changelog

## 14.0.0 - 2026-12-09

First release of Foundry Sonar.

### Added

- Keep a local catalog of Foundry systems, modules and worlds.
- See new arrivals and version changes between catalog snapshots.
- Browse the catalog in a table or card view with search and filters.
- Open package details, artwork and source links in one place.
- Find installed systems and modules from a local Foundry folder or server.
- Install, update, remove and restore packages with backups.
- Follow Foundry Store products in the same catalog.
- Read Patreon posts and open links found in them.
- Ask an AI provider for short package summaries.
- Run Sonar with Docker Compose and build the release image in CI.
- Give agents 50 MCP tools covering Patreon health, post analysis, product discovery, cache stats, backups, settings, and AI summaries.
- Preserve user-selected system favorites during local scans.
- Discover manifest and archive links from cached Patreon posts and offer install or download actions in post hover cards.
- Treat 0 as off for catalog sync, Patreon sync, and auto backup intervals.
- Page through all cached Patreon posts and show detailed Patreon metadata sync progress.
- Install readable manifest and archive artifacts directly from post hover cards.
- Prune aged metadata and image cache entries by cache period.
- Make remote installs read-only in the UI with a clear Foundry handoff.
- Remove the browser-captured Foundry Store session flow; the Services card now tests the public feed only.
- Remember dropdown filter choices per catalog view, plus Store feed and Patreon creator sorting, across browser sessions.
- Show a bottom-right toast while package operations run; click it to reopen the operations drawer.
- Keep the API responsive during installs by moving archive and file work into a child process.
- Add a New arrivals window filter with since last update, 3d, 7d default, 14d and 30days.
