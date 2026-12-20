# Feed search and illustration catalog: local prototype

## What works now

In an Expo **development** build, enter Guest demo → Feed. Tap the magnifying glass to search bundled example stories by title, summary, provider, category and curated tags. Search terms are case-insensitive and all must match; the view and selected topic are applied together. The featured example is included in search. The Feed sheet’s Filter button toggles the inline search field and topic chips. Changes filter immediately. The magnifier reveals and focuses the same field. Use × to clear the query or All to clear the topic; hiding the controls keeps active filters. Pull the handle up to browse the list, or down to reveal the lead: the latest highlight or the priority For You story. The handle also supports tapping. All filtering is performed on the device; no search, wallet, or account data leaves it.

The category and tags are stored in the local `FEED_METADATA` map. Stories select a stable illustration ID, and each of Transfers, Hotels, Cards and Guides has two original, repository-authored layered SVG illustrations. An invalid or cross-category ID falls back to that category's first illustration. No remote image or external content license is needed for these illustrations.

The Feed's **Try draft image picker · developer demo** action lets a developer choose a category and an illustration and immediately inspect its story-row preview. This is deliberately not an editor, is hidden in production builds, and has no publishing or submission action. The temporary draft remains in screen state only; leaving/unmounting the Feed discards it.

## Next: production feed and editorial workflow

The existing signed-in Feed has no live source and intentionally does not show demo stories. This change does not create a backend, editor login, durable drafts, approved source ingestion, live news or publication. Before rollout, define versioned shared category/tag vocabularies and normalized searchable fields for title, summary, program names and synonyms. Editor UI should suggest and validate tags, allow explicit thumbnail selection from a centrally versioned catalog, show a preview, and store the stable `image_id` and taxonomy with the draft. Validate category/image membership at the trusted editor boundary, retain fallback for missing/deprecated assets, and keep editor writes separate from public read access. Moderation must require human approval; do not expose drafts to readers.

For a small bounded catalog, filter cached published items locally; if it grows, use indexed full-text search with pagination and defined offline behavior. Queries must not include loyalty-account IDs or balances. Confirm asset ownership/license and accessibility text for any future images; never use scraped publisher artwork by default. Retain existing feed safety rules for deadline precision, expired/withdrawn stories, correction history, and official source attribution.
