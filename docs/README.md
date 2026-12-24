---
title: LibreMiles developer handbook
slug: /
description: Develop, test, and release the LibreMiles rewards wallet and Feed.
---

# LibreMiles developer handbook

LibreMiles is an open-source mobile wallet for loyalty balances and expiries. This handbook explains the features, data flows and operational boundaries, with links to code and verification.

| Start here | What you’ll find |
| --- | --- |
| [Local setup and testing](local-testing.md) | Run Expo and Supabase, configure sign-in, and reproduce a test. |
| [System architecture](architecture.md) | What runs on-device, what goes to Supabase, and how Wallet and Feed stay separate. |
| [Identity and settings](identity-and-settings.md) | Auth, guest isolation, profile settings and device state. |
| [Expiries](expiries.md) | How Wallet dates and batches feed the expiry overview. |
| [Partner sync status](partner-sync-status.md) | How personal sync reports become a community status. |
| [Wallet and partner sync](wallet-sync.md) | Follow a partner sign-in through an on-device update, cloud restore, and failure recovery. |
| [Feed](feed.md) | Follow a source link through verification, private review, and publication. |
| [Run a Feed Reporter](feed-agent-drafts.md) | Send a link to Muse, Dot, or Grok and review the draft in LibreMiles. |
| [Operations and releases](operations.md) | See which workflow owns each deployment. |

[Mobile app guide](mobile.md) · [Edit and preview this handbook](documentation-site.md) · [Design notes and decisions on the wiki](https://github.com/LibreMiles/libremiles/wiki)
