# Feed

**Implemented** in this checkout. Staging and physical-device rollout remain open; see the [Feed release checklist](feed-publish-backend.md#release-checklist).

Feed is a curated catalog of loyalty news. A Reporter turns a verified public link into a private brief. An Editor approves the exact revision before readers can see it.

```mermaid
flowchart LR
    Discovery["Discovery link"] --> Reporter["Reporter checks official evidence"]
    Reporter -->|Verified| Review["Private Review queue"]
    Reporter -->|Unverified| Stop["Report why; no draft"]
    Manual["Human-written draft"] --> Review
    Review -->|Editor approves exact revision| Readers["Public Feed"]
    Review -->|Editor rejects with reason| Rejected["Private audit; removed from queue"]
    classDef bad stroke-width:1.5px
    classDef private stroke-width:1.5px
    classDef public stroke-width:1.5px
    classDef hold stroke-width:1.5px
    class Stop bad
    class Review,Rejected private
    class Readers public
```

## Submit, verify, review

1. Give a public link to the Reporter. It checks original official sources and material terms.
2. The Reporter submits an original private brief with the official link directly to **Review queue**. Unverified stories aren’t submitted.
3. A human Editor checks the official source, previews the story, and approves the exact revision. An edit creates a new private revision and requires a fresh preview. The server rejects stale approvals.

An Editor can reject a private draft with a reason. The Editor’s bottom bar has **Queue**, **New draft**, and **Published**; use **New draft** to write a manual source-linked draft. In Queue and Published, tap or pull up the story sheet for the full list. Search and topic filters apply to the stories loaded in the current tab. The Reporter can submit, but cannot revise or publish.

## Correct a published story

In **Profile → Feed editor → Published** (in the bottom bar), select a live story and edit its content. Open **Reader preview**, confirm the official source, and choose **Publish correction**. The existing version stays live until that last step; unsaved edits exist only on the device. After publishing, the story keeps its original ID and publication date. The server rejects a correction based on a stale revision and records the Editor, revision, and before/after content in the private audit log. Reporters and readers cannot use these actions.

## What readers see

**Latest** reads the anonymous published catalog. **For You** matches story program IDs against Wallet programs on-device. Search and topics run locally. Saved Feed IDs exist in signed-in Wallet state, but the current Feed UI does not offer a save control. The guest demo has bundled examples and a separate **Read public feed** entry. Readers can retry a public catalog request after a network failure.

## Code and verification

- [Reporter drafts](feed-agent-drafts.md) covers account roles and the private draft payload.
- [Release and verification checklist](feed-publish-backend.md) covers RPC boundaries, isolated database testing, and staging.
- [Search and illustration notes](feed-search-and-illustrations.md) describes the bundled artwork and development-only demo.
- [Feed transport](../apps/mobile/src/data/feedTransport.ts) and [Feed editor](../apps/mobile/src/screens/FeedEditorScreen.tsx) are the client entry points.
