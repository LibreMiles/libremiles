# Feed

Feed is a curated catalog of loyalty news. A discovery link enters a private inbox. A worker can produce a linked private brief, and an editor approves the exact revision before readers can see it.

```mermaid
flowchart LR
    Discovery["Discovery link"] --> Inbox["Private Source inbox"]
    Inbox --> Worker["Worker claims and verifies"]
    Worker -->|Verified official source| Review["Private Review queue"]
    Worker -->|Unverified or expired| Attention["Needs attention with reason"]
    Manual["Human-written draft"] --> Review
    Review -->|Editor approves exact revision| Readers["Public Feed"]
```

The guide describes the implementation in development. Rollout and device verification are tracked in the [Feed release checklist](feed-publish-backend.md#release-checklist).

## Submit, verify, review

1. Paste a public link in **Profile → Feed editor → Source inbox**, or enqueue it with the source inbox skill. Duplicate links reuse the existing entry.
2. The worker claims a candidate for a limited time and checks original official sources and material terms. An inaccessible, expired, unsupported, or unverified candidate goes to **Needs attention** with a reason. When the facts are verified, the worker writes an original private brief. The inbox retains the discovery URL and the draft links to the verified original.
3. In **Review queue**, a human editor checks the source and opens the reader preview. Editing saves a new private revision and requires a new preview and confirmation. The server rejects approval of a stale revision.
4. Approval publishes the linked story, and the inbox shows **Published**. Manual source-linked drafts use the same review and approval path.

A **Reporter** uses the same account to queue sources and create private drafts. An **Editor** has the full workflow, including revision and publication. The drafting skill runs on invocation.

## What readers see

**Latest** reads the anonymous published catalog. **For You** matches story program IDs against Wallet programs on-device. Search, topics, and saved items are handled locally. The guest demo has bundled examples and a separate **Read public feed** entry. Readers can retry a public catalog request after a network failure.

## Code and verification

- [Source inbox and drafting skills](feed-agent-drafts.md) covers account roles, claims, and draft payloads.
- [Release and verification checklist](feed-publish-backend.md) covers RPC boundaries, isolated database testing, and staging.
- [Search and illustration notes](feed-search-and-illustrations.md) describes the bundled artwork and development-only demo.
- [Feed transport](../apps/mobile/src/data/feedTransport.ts) and [Feed editor](../apps/mobile/src/screens/FeedEditorScreen.tsx) are the client entry points.
