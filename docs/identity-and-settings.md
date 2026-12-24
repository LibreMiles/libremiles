# Identity, guest mode and settings

LibreMiles Auth identifies the owner of a personal Wallet. The partner's sign-in is separate and stays within the partner flow. Supabase Auth supplies the user ID used to scope local Wallet storage and cloud requests.

```mermaid
flowchart LR
    Login["LibreMiles sign-in"] --> Session["Authenticated session"]
    Session --> Local["Owner-scoped device Wallet"]
    Session --> Cloud["Owner-scoped cloud Wallet"]
    Guest["Explore as guest"] --> Sample["Read-only sample portfolio"]
    Guest --> Public["Public Feed"]
```

Each signed-in profile has its own device Wallet. Hydration and subsequent writes are tied to the active identity. The previous unowned storage is left separate from signed-in profiles. Guest mode uses sample balances and a separate path to the public Feed. It does not merge sample accounts into a personal Wallet.

## Settings and local state

Profile provides system, light and dark appearance choices, and preferences for expiry reminders, sync issues and monthly summaries. The Wallet state also stores saved Feed IDs for the signed-in profile. Those IDs and Feed search and matching data are kept on the device, outside the cloud Wallet payload.

Notification preferences are represented in the app, while actual alerts require the permission handling and delivery work described in [Mobile](mobile.md). Do not infer that toggling a preference schedules a live notification.

Cloud sync restores the owner snapshot and applies queued writes with revision checks. A session change prevents stale work from being applied to a different owner. See [Wallet and partner sync](wallet-sync.md) for the data boundary and recovery behavior.

## Code and checks

[WalletContext](../apps/mobile/src/state/WalletContext.tsx) connects identity, guest mode, settings and Wallet state. [Supabase client setup](../apps/mobile/src/auth/supabase.ts) configures the session. [Profile](../apps/mobile/src/screens/ProfileScreen.tsx) exposes settings and cloud status. Run `make mobile-test-unit` and `make mobile-typecheck` for local verification.
