# Mobile

**Implemented.** The Expo app in [`apps/mobile/`](../apps/mobile/) is the product. Design HTML under `design/` is reference material with example data.

## Run the app locally

Follow [Local testing](local-testing.md) and [Environment setup](environment.md). `make mobile-ios` builds the native iOS Simulator app. `make mobile-android` uses Expo Go. `make mobile-web` opens the browser preview. `make mobile-ios-install` installs a USB iPhone build that can run without Metro.

Metro listens on port 8091 by default. Set `MOBILE_PORT` for a separate session.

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

**Add account** opens on **Available to add**. **Filter** switches among **Available to add**, **Connected**, and **Coming soon**. **Available to add** lists only programs that are ready for automatic setup. **Coming soon** lists the remaining catalog programs and keeps them disabled. Manual entry and point edits are turned off. **Connected** lists saved programs with the same balance, unit, tier, and status details as Wallet, and opens their Wallet details. Searching for an already-saved program shows that saved account instead of another setup; if the search also matches available programs, they stay first with a link to the saved matches.

## What the current app does and does not do

| Area | Status |
| --- | --- |
| Partner sync on supported integrations, cloud Wallet restore | Implemented |
| Manual entry and point edits | Disabled for now |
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
