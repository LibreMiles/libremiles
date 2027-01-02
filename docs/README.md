---
title: LibreMiles developer handbook
slug: /
description: Develop, test, and release the LibreMiles rewards wallet and Feed.
---

# LibreMiles developer handbook

LibreMiles is an open-source mobile wallet for loyalty balances and expiries. This handbook is the contributor source of truth. It describes the code in this checkout, links to source and checks, and marks what is implemented, unreleased, or planned.

```mermaid
flowchart LR
    Partner["Official loyalty site"] --> App["Expo app"]
    App --> Wallet["Private Wallet"]
    App --> Feed["Public Feed"]
    Wallet -.-> Status["Unreleased community status"]
    Safari["Safari prototype"]
    Site["Public website"]
    Design["Design references"]
    classDef private stroke-width:1.5px
    classDef public stroke-width:1.5px
    classDef warn stroke-width:1.5px
    classDef hold stroke-width:1.5px
    class Wallet private
    class Feed,Site public
    class Status,Safari warn
    class Design hold
```

The Expo app keeps the owner Wallet and the public Feed apart. Community status is in this checkout but not on `main`. The Safari prototype is an isolated experiment. The public website and the sample design references do not share the app Wallet.

Use these labels throughout:

| Label | Meaning |
| --- | --- |
| **Implemented** | Present in this checkout and already on `main`. |
| **Unreleased** | Present in this checkout, not yet on `main`. On `feat/partner-sync-status` this is the community sync-status path. |
| **Planned** | Named in operations or design, with no matching implementation yet. |
| **Experimental** | Present as an isolated prototype, with live-device verification still open. |

## Start here

| Page | What you will find |
| --- | --- |
| [Local setup and testing](local-testing.md) | Docker, Supabase, Expo, and the checks that do not need a backend. |
| [Environment setup](environment.md) | Which `.env` file each build reads, and what must stay private. |
| [Mobile app](mobile.md) | Tabs, guest mode, and the current product map. |
| [System architecture](architecture.md) | Device, Wallet, Feed, and privacy boundaries. |

## How it works

| Page | Status |
| --- | --- |
| [Identity and settings](identity-and-settings.md) | Implemented |
| [Wallet and partner sync](wallet-sync.md) | Implemented |
| [Partner integrations](partner-integrations.md) | Implemented |
| [Partner sync status](partner-sync-status.md) | Unreleased on this branch |
| [Expiries](expiries.md) | Implemented |
| [Feed](feed.md) | Implemented; staging and device rollout still open |
| [Run a Feed Reporter](feed-agent-drafts.md) | Implemented |
| [Feed publishing and verification](feed-publish-backend.md) | Implemented |
| [Feed search and illustrations](feed-search-and-illustrations.md) | Implemented |
| [Safari extension prototype](safari-extension-prototype.md) | Experimental; official Air India path unverified on a live device |

## Design and website

| Page | What you will find |
| --- | --- |
| [Design references](design.md) | Gallery, Stitch snapshot, current Feed captures, and artwork credits. |
| [Icon library](design-icons.md) | Brand, Expo, native, web, desktop, and UI assets. |
| [Website](website.md) | Static public pages, local preview, and example-data limits. |

## Ship and maintain

| Page | What you will find |
| --- | --- |
| [Operations and releases](operations.md) | Which workflow owns each deploy, and what is still planned. |
| [Android APK releases](android-release.md) | Manual signed candidate build, verification and installation. |
| [Android beta QA and release record](android-beta-checklist.md) | Physical staging / production / public gates and draft release notes. |
| [Documentation site](documentation-site.md) | Preview, build, and handbook publishing. |

[Join LibreMiles on Discord](https://discord.gg/juvyAdwPMd) · [Design notes and decisions on the wiki](https://github.com/LibreMiles/libremiles/wiki) · [Security reports](../SECURITY.md)
