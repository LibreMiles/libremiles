# Partner integrations

**Implemented.** Nine registered adapters declare automatic sync. Signed-in iOS and native Android users can connect those programs, or track supported catalog programs and custom programs manually and edit their own manual balances. Expo Go and Android builds without isolated WebView profiles stay manual-only. The member always signs in on the official loyalty site. LibreMiles never collects partner passwords, OTPs, cookies, or session exports.

```mermaid
flowchart TD
    Catalog["Provider catalog"] --> Adapter{"Registered adapter?"}
    Adapter -->|No| Soon["Coming soon"]
    Adapter -->|Yes| Open["Open official HTTPS sign-in"]
    Open --> Challenge{"Sign-in or OTP visible?"}
    Challenge -->|Yes| Continue["Pause until the member presses Continue"]
    Continue --> Observe["Read supported account fields"]
    Challenge -->|No| Observe
    Observe --> Match{"Linked membership matches?"}
    Match -->|Yes| Save["Update local Wallet"]
    Match -->|No| Keep["Keep the last good balance"]
    classDef warn stroke-width:1.5px
    classDef ok stroke-width:1.5px
    classDef bad stroke-width:1.5px
    classDef public stroke-width:1.5px
    class Soon public
    class Continue warn
    class Save ok
    class Keep bad
```

## Android pilot isolation

Android reuses the nine existing iOS pilot screens, parser contracts and linked-member Wallet checks. On a compatible Android System WebView, LibreMiles assigns a native profile to the signed-in LibreMiles owner and the connected program before loading any page. Unlinking immediately revokes only that profile; reconnect always creates a new one. If Android keeps the retired profile loaded, LibreMiles retries physical deletion on the next app launch. Permanent account deletion applies the same cleanup to every profile owned by that account, including abandoned setup sessions, and keeps local cleanup pending until deletion succeeds. A different owner never receives the previous owner’s profile. No default CookieManager cleanup, cookie export or Android incognito fallback is used.

Android’s native message bridge accepts only top-frame messages from the partner’s expected origin and supplies the actual page URL to the existing parser. Android also carries WebView's native frame flag into the existing navigation policy, so the explicitly allowed IndiGo and Qatar child-frame origins are not treated as top-level destinations. The app does not solve or bypass any verification. An older WebView without the required profile and message capabilities remains manual-only. Native Android offers the same nine implemented adapters as iOS when those isolated profiles are available. A synthetic fixture pass does not verify a partner’s live sign-in, access permission, or a physical-device pass.

Android applies the provider’s main-document origin policy both when WebView exposes the main-frame request and when a page starts, becomes visible, or finishes. The native checks do not replay form submissions. A rejected document closes that browser view before LibreMiles invokes its partner scripts, and the user can retry with the same private profile. Android System WebView does not expose every redirect or POST to the pre-navigation callback, so this is not a guarantee that every network request can be prevented. The policy is for partner sign-in documents, not a network filter for subresources.

For native QA use `NATIVE_SMOKE_SCENARIO=partner-matrix` as described in [native release testing](native-release-testing.md). The dedicated smoke APK serves inert local HTML at the adapters’ expected page routes and blocks all partner WebView network access, even for missing fixture pages. The existing observer and Wallet code process the actual synthetic page DOM. The matrix checks sign-in handoff, saved-session refresh, expiry when the adapter captures it, interactive fallback after the synthetic session expires, unlink, and reconnect isolation for each adapter, plus local child-frame navigation vs. main-frame refusal for IndiGo and Qatar. A fixture pass does not verify a partner’s live sign-in or permission. The Emirates iOS private fallback is unchanged; Android uses only the scoped profile.

## Catalog and adapters

Catalog metadata lives in [`providers.ts`](../apps/mobile/src/data/providers.ts). Catalog-only programs stay there; do not create empty adapter folders.

| Program | Adapter | Automatic sync flag |
| --- | --- | --- |
| Air India Maharaja Club | [`air-india/`](../apps/mobile/src/loyalty-accounts/air-india/) | `true` |
| IndiGo BluChip | [`indigo/`](../apps/mobile/src/loyalty-accounts/indigo/) | `true` |
| ALL Accor Live Limitless | [`accor/`](../apps/mobile/src/loyalty-accounts/accor/) | `true` |
| Marriott Bonvoy | [`marriott/`](../apps/mobile/src/loyalty-accounts/marriott/) | `true` |
| Singapore Airlines KrisFlyer | [`singapore-airlines/`](../apps/mobile/src/loyalty-accounts/singapore-airlines/) | `true` |
| Qatar Airways Privilege Club | [`qatar-airways/`](../apps/mobile/src/loyalty-accounts/qatar-airways/) | `true` |
| Virgin Atlantic Flying Club | [`virgin-atlantic/`](../apps/mobile/src/loyalty-accounts/virgin-atlantic/) | `true` |
| Emirates Skywards | [`emirates/`](../apps/mobile/src/loyalty-accounts/emirates/) | `true` |
| British Airways Club | [`british-airways/`](../apps/mobile/src/loyalty-accounts/british-airways/) | `true` |
| Cathay Asia Miles, United MileagePlus, Flying Blue, Aeroplan, Etihad Guest, Turkish Miles&Smiles, Vietnam Airlines Lotusmiles, IHG One Rewards, Hilton Honors, Club ITC, Wyndham Rewards, Radisson Rewards, custom | Catalog only | Add account **Coming soon** lists these until setup is ready |

Some adapter instruction strings still say automatic reading is unconfirmed. The registry flag and the browser pilots are the source of truth for whether the app offers sync. Treat live partner pages as unverified until a device check says otherwise.

The Emirates pilot reads the membership number, redeemable Skywards Miles and current tier when present. The signed-in profile layout was checked in Chrome. On iOS, LibreMiles tries the saved Emirates session first. When the official profile redirects to the initial sign-in page, it starts a fresh, private WebView to avoid a blank login observed with stored Emirates website data. It does not clear the stored session. The member stays in the same private WebView for sign-in, verification and **I’ve signed in — continue**; they may need to sign in again on a future sync. The signed-out login form was verified on an iPhone 17 simulator (iOS 26.5). Live credentials, OTP and a live balance update were not tested.

The British Airways Club pilot opens `https://www.britishairways.com/nx/b/customerhub/en/gbr/your-account/`. Signed out, that route redirects to the official pre-login page, then `https://accounts.britishairways.com` for membership, password, hCaptcha, and any MFA. Extraction stays on the GBR Your account route and reads labeled Avios, membership number, and tier when those labels are present. An explicit expiry date is saved only when the page shows one. The app offers British Airways setup and sync in both development and release builds on iOS, with no environment flag. A member confirmed the flow on the iOS simulator; that does not establish provider permission or validate a release build on a physical device.

British Airways and Emirates, like the other native partner integrations, refresh an existing account only after this device has verified the linked membership. The original device enrolls a private server-scoped verifier only after a fresh partner observation of the exact canonical Wallet row. A restored Wallet copy can use **Sync now** when that verifier is enrolled. The second device signs in independently, the server matches that membership, and the existing owner-scoped row and history stay in place. A different membership is refused. Restore never returns the verifier, and client parsing is not provider attestation. Legacy rows without a trusted verifier stay view-only. Do not remove a restored copy to reconnect: a cloud removal also removes the entry from other signed-in devices after they sync. **Disconnect on this device** remains separate from that all-device Remove.

## Shared pieces

- [`types.ts`](../apps/mobile/src/loyalty-accounts/types.ts) — adapter, login entry, and portal result contracts.
- [`registry.ts`](../apps/mobile/src/loyalty-accounts/registry.ts) — `getPartnerIntegration` and the **Sync supported** / **Auto-sync coming soon** labels.
- [`authHandoff.ts`](../apps/mobile/src/loyalty-accounts/authHandoff.ts) — pauses automation on visible sign-in or OTP until **Continue**. After Continue, the loaded account page is re-stamped so the first capture is kept even if the WebView applies the resumed start script late. The partner window then shows a success or failure result sheet with the captured balance, and with tier and expiry when those fields were saved. Failure keeps the actual error message, **Try again**, and **Close**.
- [`portalLauncher.ts`](../apps/mobile/src/loyalty-accounts/portalLauncher.ts) — HTTPS and host checks.
- [`partnerSession.ts`](../apps/mobile/src/loyalty-accounts/partnerSession.ts) — opens or retires device-local iOS profiles. JavaScript receives only an opaque binding or a cleanup result, never cookies or web storage.

Summary extraction stays on each partner’s verified account routes. Sign-in hosts and login paths are navigation only.

| Program | Summary origin and routes | Sign-in navigation only |
| --- | --- | --- |
| Air India | `www.airindia.com` Maharaja Club account-summary, points, and tier-status pages | Maharaja Club landing |
| IndiGo | `www.goindigo.in` `/account/my-profile.html` and `/loyalty/dashboard.html` | `/loyalty` landing |
| Accor | `https://all.accor.com` `/account/en/my-information` for membership ID, then `/account/en/my-loyalty-program` for Reward points validity | `https://login.accor.com` |
| Marriott | `https://www.marriott.com` loyalty account routes | `https://www.marriott.com/sign-in.mi` |
| KrisFlyer | `https://www.singaporeair.com` KrisFlyer account routes | Login and sign-in paths. On the official login form, Remember Me is selected once before the member signs in; the member can clear it. |
| Qatar Airways | `https://www.qatarairways.com` post-login dashboard routes | `login.mobile.html` |
| Virgin Atlantic | `https://www.virginatlantic.com` Flying Club account overview routes | `https://identity.virginatlantic.com` |
| Emirates | `www.emirates.com/in/english/skywards/account/my-profile/personal-details/` | `https://accounts.emirates.com`, plus first-party `*.emirates.com` and `https://emirates.okta-emea.com` SSO hops. Extraction stays on the personal-details route. |
| British Airways | `www.britishairways.com/nx/b/customerhub/en/gbr/your-account/` | `https://accounts.britishairways.com`, plus first-party `*.britishairways.com` hops and observed hCaptcha subframes. Extraction stays on the GBR Your account route. |

## Private sign-ins on iOS 17+

Each LibreMiles Auth UID and provider gets a separate, persistent WebKit website data store on this device. Signing out closes the view; signing back into the *same LibreMiles account* can resume that partner session if the partner still accepts it. A new UID, even for the same email, starts fresh. An Emirates private retry uses a separate ephemeral store. Google OAuth, Safari, and Android are not part of this change.

On upgrade, everyone signs in again on their first partner visit. The app does not read, import or assign cookies from the old shared store. Only the separate **Clear old shared partner sign-ins** action clears old sessions, after consent. Unlinking a partner retires only that UID/provider; confirmed account deletion also covers abandoned sign-ins for that UID. The device records retirement before asking WebKit to remove the store. If removal is busy or fails, the old binding cannot be reopened; removal retries on a later launch/foreground or explicit retry.

The mobile package postinstall applies a version-checked iOS-only patch to the pinned React Native WebView. The pod refuses an unpatched installation. The adapter must never load its source before a native binding exists. Expo Go and older clients without the native module cannot open these private partner sign-ins.

Run `bash apps/mobile/tests/native/partner-store/run-ios-partner-store-regression.sh` from the repository root on an Apple Silicon Mac. It creates its own disposable simulator and tests actual WebKit cookies and storage across two synthetic users, relaunch and deferred deletion. Component tests separately verify that all nine pilot entry points supply their owner and provider without changing navigation/message handlers.

## Add or change an adapter

1. Add `apps/mobile/src/loyalty-accounts/<partner-id>/` and register it in [`registry.ts`](../apps/mobile/src/loyalty-accounts/registry.ts). Keep `automaticSyncAvailable: false` until the path is verified.
2. Allow only exact HTTPS first-party origins and verified summary routes. Reject lookalike hosts. Do not guess third-party hosts or auto-click auth controls.
3. Wire [`authHandoff.ts`](../apps/mobile/src/loyalty-accounts/authHandoff.ts) so visible sign-in or OTP challenges pause automation until the member presses **Continue**. Keep reloads paused and reject stale document messages so a late response from an earlier page cannot complete a new attempt.
4. Hash member identity locally with SHA-256, scoped per owner and provider. Reject mismatches. Preserve the last good balance, tier, expiry precision, and observation time on failure.
5. On iOS, render `PartnerWebView` with the captured LibreMiles Auth UID and canonical provider ID. The native allowlist is in [PartnerWebsiteData.swift](../apps/mobile/modules/partner-session/ios/PartnerWebsiteData.swift); update its domain fixtures as needed. Account removal calls `clearOwnedPartnerStores(ownerId, providerId)`. Do not use the legacy clear action to unlink. Rebuild the native iOS app after native changes.
6. Add synthetic parser, handoff, origin-gate, and persistence tests. Run `make mobile-typecheck` and `make mobile-test-unit`.

A member login does not by itself authorize automated access. Without a documented interface or provider approval, ship manual entry or the official sign-in handoff only.

The isolated [Safari prototype](safari-extension-prototype.md) is a separate experiment. Mobile sync uses these adapters.

## Code and checks

Follow the [loyalty integration skill](../.agents/skills/libremiles-loyalty-integration/SKILL.md). Wallet save, cloud copy, and recovery are in [Wallet and partner sync](wallet-sync.md). Community health is in [Partner sync status](partner-sync-status.md).
