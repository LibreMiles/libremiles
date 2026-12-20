---
name: libremiles-loyalty-integration
description: Add or change a LibreMiles loyalty program adapter, manual account entry, authorized partner connection, or balance sync. Use for provider integrations, not LibreMiles account sign-in or Feed.
---

# Develop a loyalty integration

1. Decide the scope: catalog/manual only, official partner sign-in link, or authorized automatic sync. Catalog-only programs belong in [providers.ts](../../../apps/mobile/src/data/providers.ts); don't create empty adapter folders. Use the [partner integration guide](../../../apps/mobile/src/loyalty-accounts/README.md) and one comparable adapter for paths and conventions. The implementation lives under `src/loyalty-accounts/`, even where older docs say `src/integrations/`.
2. Verify the partner's official sign-in entry and whether the intended automated data access is permitted. A member's login does not establish permission for automated access. Without a documented authorized interface or provider approval, keep automatic sync unavailable and ship manual entry or the official sign-in handoff only. Don't rely on private endpoints or bypass partner sign-in or verification.
3. Reuse the shared adapter contracts, registry and handoff where applicable. Keep sign-in and verification under the partner's control; the app waits for explicit **Continue** when a handoff is needed. Never collect, store, export, log or send partner passwords, OTPs, cookies, session material or raw account responses. If native session cleanup is in scope, follow the integration guide and validate domain-scoped cleanup with synthetic data.
4. For authorized sync, treat redeemable balance, tier and expiry as separate fields. Keep date precision, preserve known optional fields when the provider omits them, and leave the previous good wallet state intact on failed or canceled observations. Record the successful partner-fetch time at observation, not upload or retry. Keep automatic sync off by default for the new adapter until its rollout is authorized and verified.
5. Add synthetic regression tests for relevant success, cancellation, retry, already signed-in vs handoff, stale callbacks, and partial or invalid results. Run `make mobile-typecheck` and `make mobile-test-unit`. If testing the mobile flow, follow [iOS simulator validation](../libremiles-ios-simulator/SKILL.md), entering through the actual Add account or account details screen.

Report the adapter's enabled capabilities, which fixture/entry point passed, and what remains unverified. Do not label synthetic validation as live partner verification.
