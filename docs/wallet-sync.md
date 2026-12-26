# Wallet and partner sync

**Implemented.** **Partner sync** reads a loyalty account and updates the device’s Wallet. **Cloud sync** copies supported Wallet fields to the signed-in owner’s Supabase account and restores them across devices. The loyalty site and LibreMiles have separate sign-ins.

```mermaid
sequenceDiagram
    actor Member
    participant Partner as Official partner WebView
    participant Wallet as Local Wallet
    participant Cloud as Supabase Wallet RPCs
    Member->>Partner: Sign in and complete verification
    Member->>Partner: Continue after the auth handoff
    Partner->>Wallet: Validated balance, tier, and supported expiry
    Wallet->>Wallet: Check linked account and save the observation
    opt Signed-in LibreMiles account
        Wallet->>Cloud: Queue and submit the allowed Wallet fields
        Cloud-->>Wallet: Restore state and return current revision
    end
```

## Wallet accounts and balances

The Wallet holds accounts with their program, unit, balance and optional tier and expiry data. Partner sync creates or updates accounts. Balances remain grouped by unit, so miles and points are not added together. The overview and account detail views derive their data from the active device Wallet, including available balance history and sync timestamps.

Nine registered adapters declare automatic sync availability on iOS. Signed-in iOS and Android users can track named or custom programs manually and edit their own manual balances. The first Android beta is manual-first; Android partner sync requires an individually authorized validation or rollout build. Exact fields and supported routes vary by adapter. Changes to balances, deletion and cloud replay use owner-scoped state and revision checks.

## From partner sign-in to a saved balance

1. The user chooses a supported program and opens its official sign-in. The adapter restricts navigation and observation to the partner’s approved origins and routes.
2. If the WebView displays sign-in or verification, the handoff pauses automated reading. The member completes the challenge and presses **Continue**. A late response from an earlier page cannot complete the new attempt. Continue re-stamps the account document so the first capture is not dropped if the WebView still has the paused start script.
3. On a verified account page, the adapter reads redeemable points or miles. It captures tier and expiry where supported. The app validates the observation and checks the locally linked membership before updating the Wallet.
4. A successful read records when the balance was observed. Balance edits, cloud retries, and later enrichment preserve that observation time. After the partner page closes, LibreMiles shows a success or failure result sheet with the captured balance, and with tier and expiry when those fields were saved. Failure keeps the actual error message, **Try again**, and **Close**.

The mobile registry includes Air India Maharaja Club, IndiGo BluChip, Accor ALL, Marriott Bonvoy, Singapore Airlines KrisFlyer, Qatar Airways Privilege Club, Virgin Atlantic Flying Club, Emirates Skywards, and British Airways Club. Supported fields vary by partner.

## What reaches Supabase

Cloud sync is enabled by default for signed-in LibreMiles accounts when the backend is configured. Local changes are queued. The first cloud cycle restores the owner’s snapshot before replaying writes. The backend authorizes the signed-in owner, checks write revisions, and keeps a history of successful balance observations.

| Included in the cloud Wallet | Kept out of the cloud payload |
| --- | --- |
| Wallet profile, account label, program, category, unit, balance, tier, and timing metadata | Loyalty passwords, OTPs, session tokens, cookies, and raw partner pages |
| Supported expiry fields and balance history | Member IDs, provider matching keys, notes, and Feed data |

## Reconnect and recovery

- An expired partner session sends the member back through sign-in. A login challenge, account mismatch, or failed read preserves the last good balance and its observation time.
- On a device where the membership is linked, unlinking clears the saved LibreMiles browser session on that device. Removing a cloud Wallet account also removes its balance, expiry details, and history from other signed-in devices after they sync. It does not close the provider membership or change its points. If you deliberately replace the account with a different membership, the new link creates a new cloud record; later observations cannot revive a deleted account.
- A restored copy with no local membership key is view-only for partner sync on that device, including British Airways and Emirates. You can refresh from a device where the membership is linked. Do not remove a restored copy just to try reconnecting it: Wallet removal is not device-only, and the app cannot yet verify a relink to the existing cloud row.
- A failed cloud request leaves the device’s Wallet available. The outbox retains pending changes. The cloud layer checks current revisions and deleted records before replay so an old queued write cannot silently resurrect a removed account.

Community-reported health is calculated separately from an individual Wallet sync. See [Partner sync and community status](partner-sync-status.md).

## Code and verification

Start with [Partner integrations](partner-integrations.md), [Wallet state](../apps/mobile/src/state/WalletContext.tsx), and the [cloud outbox](../apps/mobile/src/data/cloudWallet.ts). Run `make mobile-test-unit` for handoff, partner parsing, ownership, and cloud queue tests. Use synthetic accounts and fixtures for automated coverage. See [Local testing](local-testing.md) for backend and simulator setup.
