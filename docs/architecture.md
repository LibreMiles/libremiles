# System architecture

**Implemented**, except the community sync-status path, which is **unreleased** on this branch.

The Expo mobile app has two independent data paths. The Wallet keeps an owner’s accounts on the device and syncs a defined subset to Supabase. Feed reads a public catalog and matches stories to Wallet programs on the device.

```mermaid
flowchart LR
    Partner["Official loyalty site"] -->|Member signs in| Device["Expo app and local Wallet"]
    Device -->|Owner-scoped wallet RPCs| Wallet["Private Supabase Wallet"]
    Wallet -->|Restore| Device
    Editor["Human editor"] -->|Approve exact revision| Catalog["Public Feed catalog"]
    Catalog -->|Anonymous published read| Device
    classDef private stroke-width:1.5px
    classDef public stroke-width:1.5px
    class Wallet private
    class Catalog public
```

| Surface | Responsibility |
| --- | --- |
| `apps/mobile/` | React Native UI, Google or local development sign-in, local Wallet, partner adapters, Feed reader, and editor UI. |
| `supabase/` | Auth and Postgres. Wallet tables use owner row-level security and scoped write RPCs. Feed has separate public-read and private editorial RPCs. |
| [`apps/website/`](website.md) | Static public website, deployed independently from the handbook. |
| [`apps/safari-extension-prototype/`](safari-extension-prototype.md) | Separate Safari experiment. Mobile sync uses its own adapters. |
| [`design/`](design.md) | Interface references and interactive prototypes using example data. |

## Privacy boundaries

- A member signs in to the official loyalty site themselves. The mobile adapter extracts supported fields on the device after sign-in.
- Cloud Wallet stores a defined account and profile subset for the signed-in owner. Loyalty passwords, OTPs, cookies, member IDs, matching keys, notes, and Feed data stay out of the cloud payload. See [Wallet and partner sync](wallet-sync.md#what-reaches-supabase).
- Public Feed requests carry no Wallet identifiers, balances, user token, or search query. Editor and worker operations have their own server-side authorization. See [Feed](feed.md).
- Guest demo uses bundled examples and can also open the separately labeled public Feed.

On this branch, community sync-status events stay anonymous for 90 days. A private 24-hour pseudonymous vote uses SHA-256 of the Auth account ID and partner, which remains linkable to a known account ID while the vote exists. That path is unreleased. See [Partner sync and community status](partner-sync-status.md).

## Environments

Use [local Supabase and Expo](local-testing.md) for development. The Feed checklist describes remaining [staging and device verification](feed-publish-backend.md#release-checklist). [Operations](operations.md) describes the release gate for production Supabase and the independent static site workflows.
