# LibreMiles Mobile Partner Integrations

Each supported partner adapter lives under `apps/mobile/src/integrations/<partner-id>/` using the canonical `ProviderId` from `src/types/wallet.ts` (currently `air-india`). Catalog-only programs stay in `src/data/providers.ts` without placeholder adapter folders.

## Layout

- `types.ts` — Shared `PartnerIntegrationAdapter`, `PartnerLoginEntry`, and `PartnerPortalLaunchResult` contracts.
- `registry.ts` — Maps a `ProviderId` to its active adapter via `getPartnerIntegration` and provides the shared auto-sync status label mapping (`getProviderAutoSyncStatus`, `resolveAutoSyncStatus`).
- `portalLauncher.ts` — Pure session gating (`authenticated` only), official HTTPS/host validation, and browser return handling.
- `browserTransport.ts` — Expo `WebBrowser` transport delegating to `portalLauncher.ts`.
- `air-india/index.ts` — First partner adapter (`airIndiaIntegration`), holding Air India’s official login URL (`www.airindia.com`), account instructions, and unchanged-balance return message.

## Adapter Responsibilities (Active vs. Future)

1. **Login entry & account instructions (active)**
   - Provides the verified HTTPS login URL, allowed host, plain instructions shown on provider selection and account details, and browser-return message.
2. **Eventual automatic balance retrieval (inactive)**
   - Reserved for reading the member's redeemable points/miles balance (e.g., Maharaja Points) from a supported integration source after explicit user-authorized sign-in, validating units and integer bounds before updating the personal wallet.
3. **Eventual automatic membership tier retrieval (inactive)**
   - Kept separate from redeemable balance retrieval. Reserved for reading status/tier metadata (such as tier name or tier points) without mixing tier points into redeemable reward balances or adding speculative runtime hooks today.

## Boundaries

- Never capture credentials, passwords, OTPs, cookies, or session exports.
- Keep the isolated Safari prototype under `apps/safari-extension-prototype/` separate from `apps/mobile/`.
