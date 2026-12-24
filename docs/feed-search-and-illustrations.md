# Feed search and illustrations

**Implemented.** Search, topic filters, and catalog illustrations run on the device. No search query, Wallet identifier, or account data is sent with those actions.

```mermaid
flowchart TD
    Open["Open Feed"] --> Mode{"Guest demo?"}
    Mode -->|Yes| Demo["Bundled example stories"]
    Mode -->|No| Live["Anonymous published catalog"]
    Demo --> Filter["On-device query, topic, and Latest or For You"]
    Live --> Filter
    Filter --> Art["Resolve catalog illustration"]
    Art --> Fallback{"Valid ID for this topic?"}
    Fallback -->|Yes| Show["Show the chosen illustration"]
    Fallback -->|No| First["Use that topic's first illustration"]
    classDef hold stroke-width:1.5px
    classDef public stroke-width:1.5px
    classDef ok stroke-width:1.5px
    classDef warn stroke-width:1.5px
    class Demo hold
    class Live public
    class Show ok
    class First warn
```

## Guest demo

In an Expo **development** build, enter Guest demo → Feed. Tap the magnifying glass to search bundled example stories by title, summary, provider, category, and curated tags. Search terms are case-insensitive and all must match. The view and selected topic apply together. The search field stays visible below the Feed list heading. Filter toggles only the compact topic chips. The magnifier raises the sheet and focuses the same search field. Use × to clear the query or All to clear the topic. Pull the handle up to browse the list, or down to reveal the lead story.

Guest category and tags live in the local [`FEED_METADATA`](../apps/mobile/src/data/feedCatalog.ts) map. [`filterFeed`](../apps/mobile/src/data/feedCatalog.ts) applies that guest search.

The Feed's **Try draft image picker · developer demo** action lets a developer choose a category and an illustration and inspect the story-row preview. It is hidden in production builds, is not an editor, and discards the temporary draft when the screen unmounts.

## Connected Feed

The live Feed uses [`matchedStories`](../apps/mobile/src/data/curatedFeed.ts) over the published catalog. It searches title, summary, source name, topic, program IDs, program names, and tags. **For You** keeps stories whose program IDs match the local Wallet. The editor can select a category and catalog thumbnail on a private draft.

Each of Transfers, Hotels, Cards, and Guides has two original SVG illustrations in [`FEED_IMAGES`](../apps/mobile/src/data/feedCatalog.ts). An invalid or cross-category ID falls back to that category's first illustration. No remote image is required.

See [Feed](feed.md) for reader and reviewer behavior and [the release checklist](feed-publish-backend.md#release-checklist) for rollout verification. Unit coverage lives in [`feedCatalog.test.ts`](../apps/mobile/src/__tests__/feedCatalog.test.ts) and [`curatedFeed.test.ts`](../apps/mobile/src/__tests__/curatedFeed.test.ts).
