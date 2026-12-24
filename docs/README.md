---
title: LibreMiles developer handbook
slug: /
description: Develop, test, and release the LibreMiles rewards wallet and Feed.
---

# LibreMiles developer handbook

LibreMiles is an open-source mobile wallet for loyalty balances and expiries. This handbook follows the two main features end to end and shows where to run and test them.

| Start here | What you’ll find |
| --- | --- |
| [Local setup and testing](local-testing.md) | Run Expo and Supabase, configure sign-in, and reproduce a test. |
| [System architecture](architecture.md) | What runs on-device, what goes to Supabase, and how Wallet and Feed stay separate. |
| [Wallet and partner sync](wallet-sync.md) | Follow a partner sign-in through an on-device update, cloud restore, and failure recovery. |
| [Feed](feed.md) | Follow a source link through verification, private review, and publication. |
| [Run a Feed Reporter](feed-agent-drafts.md) | Send a link to Muse, Dot, or Grok and review the draft in LibreMiles. |
| [Operations and releases](operations.md) | See which workflow owns each deployment. |
| [Android APK releases](android-release.md) | Build, sign and attach the APK to each published release. |

[Mobile app guide](mobile.md) · [Edit and preview this handbook](documentation-site.md) · [Design notes and decisions on the wiki](https://github.com/LibreMiles/libremiles/wiki)
