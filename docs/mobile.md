# Mobile

**Implemented.** The Expo app in [`apps/mobile/`](../apps/mobile/) is the product. Design HTML under `design/` is reference material with example data.

## Run the app locally

Follow [Local testing](local-testing.md) and [Environment setup](environment.md). `make mobile-ios` builds the native iOS Simulator app. `make mobile-android` builds and runs the native Android app with Metro, including partner sign-in and sync. Use `make mobile-ios-go` or `make mobile-android-go` for an optional Expo Go preview without partner sync. The native and Go commands for each platform share that platform’s port. For a USB Android phone, use `make mobile-android-install` (no Metro). `make mobile-web` opens the browser preview. `make mobile-ios-install` installs a USB iPhone build that can run without Metro.

Default Metro ports: Android `8091`, iOS `8092`, and web `8093`. A Make target restarts Metro from the same worktree on its selected port. To pick another unused port, set `MOBILE_PORT`.

## Product map

```mermaid
flowchart LR
    Welcome["Welcome"] --> Google["Continue with Google"]
    Welcome --> Local["Continue with Local Dev Auth"]
    Welcome --> Guest["Explore as guest"]
    Google --> Tabs["Wallet · Feed · Expiries · Profile"]
    Local --> Tabs
    Guest --> Tabs
    Tabs --> Add["Add account from Wallet"]
    Tabs --> Editor["Feed editor from Profile"]
    classDef ok stroke-width:1.5px
    classDef warn stroke-width:1.5px
    classDef hold stroke-width:1.5px
    classDef public stroke-width:1.5px
    classDef private stroke-width:1.5px
    class Google ok
    class Local warn
    class Guest hold
    class Tabs public
    class Editor private
```

The signed-in and guest apps use four tabs: **Wallet**, **Feed**, **Expiries**, and **Profile**. Accounts are managed from Wallet. Appearance and notification preferences live on Profile. Editors open **Feed editor** from Profile when the server allowlist grants that role.

**Explore as guest** opens a read-only sample portfolio and a separately labeled public Feed. Guest sample accounts never merge into a personal Wallet.

A Google session, or the local development shortcut, is required for a personal Wallet. Partner sign-in is a separate official-site flow. See [Identity](identity-and-settings.md) and [Partner integrations](partner-integrations.md).

**Add account** opens on **Available to add**. On iOS and Android, signed-in users can choose **Add manually** for a named program or **Add custom program manually**. Where partner sync is available, **Connect** remains a separate choice. Named entries prefill the program and points unit. A full-balance expiry can be left blank, entered as a month (`YYYY-MM`), or given an exact date; a month is never turned into a day. Open a manual account in Wallet to edit its balance and expiry or remove it. Guest wallets are read-only. Native Android offers the same nine implemented partner connections as iOS when isolated WebView profiles are available; Expo Go remains manual-only.

On iOS, **Available to add** lists programs ready for automatic setup. **Coming soon** lists unavailable programs. On both platforms, **Connected** opens saved Wallet entries. Searching for an already-saved program shows the saved account instead of another setup.

## What the current app does and does not do

| Area | Status |
| --- | --- |
| Partner sync on supported integrations, cloud Wallet restore | Implemented |
| Manual entry and point edits | Signed-in iOS and Android Wallets; synced balances are not manually editable |
| Feed reader, search, editor review, Reporter drafts | Implemented |
| Community partner sync status in Add account and Account details | Unreleased on this branch |
| Saved Feed IDs stored on the device | Implemented as local state; no reader save control is wired in the Feed UI |
| Expiry reminder and monthly summary toggles | Implemented as preferences only |
| Live notification permission, scheduling, and delivery | Planned |
| Desktop app, browser extension product, separate web dashboard | Planned / out of current phase |

The header bell currently opens Expiries. It is not a delivered notification inbox.

## Design references

| Flow | Gallery keys |
| --- | --- |
| Wallet and identity | welcome, signin, first-run, portfolio, accounts, details, settings |
| Add and manage | add, manual, install, providers, consent, login, provider-settings |
| Sync | sync, enabled, progress, success, reconnect, mismatch, failure, unsupported |
| Expiry | expiries, notification-expiry |
| Feed | feed-latest, feed-for-you, feed-article, feed-search, feed-saved, feed-notifications |

Use `design/stitch/{light\|dark}-mobile-{key}.html` and `design/screenshots/`. The [wallet flow prototype](../design/wallet-flows.html) demonstrates transitions. Follow [Design references](design.md) when changing references. Design keys such as `feed-saved` and `notification-expiry` can exist before the matching product behavior ships.
