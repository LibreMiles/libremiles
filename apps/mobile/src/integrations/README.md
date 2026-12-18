# LibreMiles Mobile Partner Integrations

Each supported partner adapter lives under `apps/mobile/src/integrations/<partner-id>/` using the canonical `ProviderId` from `src/types/wallet.ts` (currently `air-india`, `indigo`, `accor`, and `marriott`). Catalog-only programs stay in `src/data/providers.ts` without placeholder adapter folders.

## Layout

- `types.ts` — Shared `PartnerIntegrationAdapter`, `PartnerLoginEntry`, and `PartnerPortalLaunchResult` contracts.
- `registry.ts` — Maps a `ProviderId` to its active adapter via `getPartnerIntegration` and provides the shared auto-sync status label mapping (`getProviderAutoSyncStatus`, `resolveAutoSyncStatus`).
- `portalLauncher.ts` — Pure session gating (`authenticated` only), official HTTPS/host validation, and browser return handling.
- `browserTransport.ts` — Expo `WebBrowser` transport delegating to `portalLauncher.ts`.
- `authHandoff.ts` — Explicit sign-in handoff state machine pausing automation on visible auth/OTP challenges until the user presses Continue.
- `partnerSession.ts` — Shared wrapper around the local iOS native module (`AirIndiaSession`) for domain-scoped WebView session/cookie clearing on account removal (without reading or exposing cookie values to JS).
- `air-india/` — Air India Maharaja Club adapter (`www.airindia.com`), tier badges, sync rules, read-only observer script, and browser pilot.
- `indigo/` — IndiGo BluChip adapter (`www.goindigo.in`), tier badges (`Blu 3`/`Blu 2`/`Blu 1`), sync rules, read-only observer script, and browser pilot.
- `accor/` — ALL - Accor Live Limitless adapter (`all.accor.com`), tier badges (Classic through Limitless), sync rules, read-only observer script, and browser pilot. Summary extraction stays on `https://all.accor.com` account routes. `https://login.accor.com` is sign-in navigation only.
- `marriott/` — Marriott Bonvoy adapter (`www.marriott.com`), tier badges (Member through Ambassador Elite), sync rules, read-only observer script, and browser pilot. Summary extraction stays on `https://www.marriott.com` loyalty account routes. `https://www.marriott.com/sign-in.mi` is sign-in navigation only.

## Adapter Responsibilities (Active vs. Future)

1. **Login entry & account instructions (active)**
   - Provides the verified HTTPS login URL, allowed host, plain instructions shown on provider selection and account details, and browser-return message.
2. **Eventual automatic balance retrieval (inactive)**
   - Reserved for reading the member's redeemable points/miles balance (e.g., Maharaja Points, BluChips) from a supported integration source after explicit user-authorized sign-in, validating units and integer bounds before updating the personal wallet.
3. **Eventual automatic membership tier retrieval (inactive)**
   - Kept separate from redeemable balance retrieval. Reserved for reading status/tier metadata (such as tier name or tier points) without mixing tier points into redeemable reward balances.

## New Partner Integration Checklist

When adding a new synced WebView partner integration:

1. **Adapter & registry:** Add `src/integrations/<partner-id>/` and register it in `registry.ts` (`automaticSyncAvailable: false` until verified).
2. **Exact origin & path gating:** Allow only exact HTTPS first-party origins and verified summary/profile routes; never guess third-party hosts or auto-click auth controls.
3. **Explicit auth handoff:** Wire `authHandoff.ts` so visible sign-in/OTP challenges pause automation until the user presses Continue, keeping reloads paused and rejecting stale document messages.
4. **Owner- & provider-scoped identity hash:** Hash member identity locally with SHA-256 scoped per owner and provider, reject mismatches, and preserve prior good balance/tier/expiry precision/timestamp on failures.
5. **Domain-scoped native session clearing on removal (required for iOS):**
   - Add the canonical `ProviderId` -> exact root domain mapping to `allowedPartnerDomains` in `apps/mobile/modules/air-india-session/ios/AirIndiaWebsiteData.swift`.
   - Never read, export, or return cookie/session values to JS — return only a boolean confirmation.
   - Add the new provider and lookalike-domain assertions to `apps/mobile/scripts/test-air-india-session.swift`.
   - Wire `clearPartnerSession(account.providerId)` from `src/integrations/partnerSession.ts` into **Remove** in `src/screens/AccountDetailsScreen.tsx`, and update the confirmation copy.
   - Rebuild the native iOS app (`make mobile-ios` for Simulator, `make mobile-ios-install` for device) after native changes.
6. **Tests:** Add focused parser, handoff, origin-gate, and persistence regression tests using synthetic fixtures only, and run `make mobile-typecheck` + `make mobile-test-unit`.

## Boundaries

- Never capture credentials, passwords, OTPs, cookies, or session exports.
- Keep the isolated Safari prototype under `apps/safari-extension-prototype/` separate from `apps/mobile/`.
