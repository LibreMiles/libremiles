# Feed search and illustrations

## Guest demo

In an Expo **development** build, enter Guest demo → Feed. Tap the magnifying glass to search bundled example stories by title, summary, provider, category and curated tags. Search terms are case-insensitive and all must match; the view and selected topic are applied together. The featured example is included in search. The search field is always visible below the Feed list heading. Filter toggles only the compact topic chips; changes filter immediately. The magnifier raises the sheet and focuses the same search field. Use × to clear the query or All to clear the topic; hiding the chips keeps the active topic. Pull the handle up to browse the list, or down to reveal the lead: the latest highlight or the priority For You story. The handle also supports tapping. All filtering is performed on the device; no search, wallet, or account data leaves it.

The category and tags are stored in the local `FEED_METADATA` map. Stories select a stable illustration ID, and each of Transfers, Hotels, Cards and Guides has two original, repository-authored layered SVG illustrations. An invalid or cross-category ID falls back to that category's first illustration. No remote image or external content license is needed for these illustrations.

The Feed's **Try draft image picker · developer demo** action lets a developer choose a category and an illustration and immediately inspect its story-row preview. This is deliberately not an editor, is hidden in production builds, and has no publishing or submission action. The temporary draft remains in screen state only; leaving/unmounting the Feed discards it.

## Connected Feed

The live Feed uses the same on-device search and category filtering over the published catalog. The editor can select a category and catalog thumbnail on a private draft. See [Feed](feed.md) for reader and reviewer behavior and [the release checklist](feed-publish-backend.md#release-checklist) for rollout verification.
