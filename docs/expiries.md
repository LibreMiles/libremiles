# Expiries

**Implemented.** The Expiries screen derives its overview from the current Wallet accounts and the reference date. It uses account expiry dates, expiry batches and supported partner-provided month and year information. Accounts without usable expiry information appear separately as unknown.

```mermaid
flowchart LR
    Account["Wallet accounts"] --> Dates["Validate dates and expiry precision"]
    Batches["Expiry batches"] --> Dates
    Dates --> Upcoming["Upcoming expiry summary"]
    Dates --> Unknown["Unknown expiry accounts"]
    Upcoming --> Screen["Expiries screen"]
    Unknown --> Screen
    classDef ok stroke-width:1.5px
    classDef hold stroke-width:1.5px
    classDef public stroke-width:1.5px
    class Upcoming ok
    class Unknown hold
    class Screen public
```

A partner observation can include an expiry alongside a balance and tier. The Wallet keeps month-and-year precision when the partner does not provide an exact day. A failed or partial sync preserves previously known optional fields, as described in [Wallet and partner sync](wallet-sync.md).

The reminder preference is part of profile settings. Live notification permissions, scheduling, and delivery are **planned**. A preference or a design reference does not mean alerts are delivered. The header bell currently opens this screen.

## Code and checks

[ExpiriesScreen](../apps/mobile/src/screens/ExpiriesScreen.tsx) builds the screen from Wallet accounts. [Date helpers](../apps/mobile/src/utils/dates.ts) validate expiry precision, and [formatting helpers](../apps/mobile/src/utils/format.ts) build upcoming expiry summaries. Mobile unit tests cover date and Wallet behavior.
