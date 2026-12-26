# Partner sync and community status

**Unreleased** on this branch. The ingest, aggregate, and in-app indicator are in this checkout. The Better Stack monitors and public rows require production setup.

The Wallet records when a member last synced their own account. The community indicator answers a different question — how often have recent syncs succeeded for this partner across LibreMiles?

## How a sync reaches the app

```mermaid
flowchart TD
    Start["Partner sync in the app"] --> Check{"Valid observation for the linked membership?"}
    Check -->|Yes| Save["Update personal Wallet"]
    Check -->|No| Keep["Keep the last good balance"]
    Save -->|Queue wallet changes| Cloud["Private cloud Wallet"]
    Save -->|Success| Report["Signed-in outcome report"]
    Keep -->|Reported failure| Report
    subgraph Backend["Supabase"]
        Ingest["sync_event_ingest_v1"] --> Validate["Validate, size-check, and rate-limit"]
        Validate --> Votes[("Private 24h pseudonymous votes")]
        Validate --> Events[("Anonymous 90-day reports")]
        Votes --> Aggregate["sync_status_v1"]
        Events --> Cleanup["Hourly cleanup"]
        Votes --> Cleanup
    end
    Report --> Ingest
    Aggregate -->|Known status| App["Add Account and Account Details"]
    Aggregate -.-> Publisher["Better Stack partner monitors"]
    Publisher -.-> Page["Public status page"]
    Publisher -.-> Alerts["Slack and email alerts"]
    classDef ok stroke-width:1.5px
    classDef bad stroke-width:1.5px
    classDef private stroke-width:1.5px
    classDef public stroke-width:1.5px
    classDef planned stroke-width:1.5px
    class Save ok
    class Keep bad
    class Cloud,Ingest,Validate,Votes,Events,Aggregate,Cleanup private
    class App public
    class Publisher,Page,Alerts planned
```

Solid arrows show the implemented flow. Dashed arrows show Better Stack checks and incident routing. The [mobile indicator](../apps/mobile/src/components/PartnerSyncStatusLine.tsx) uses a five-minute cache only while that cache is still fresh, and hides unknown results.

The partner WebView and LibreMiles Auth are separate sessions. The adapter validates the partner observation and checks the linked membership before saving it. Failures and mismatches preserve the last good Wallet state. For the personal Wallet path, matching, cloud sync, retries and unlinking, see [Wallet and partner sync](wallet-sync.md).

## What a report contains

Reporting is opt-in. The mobile app submits from the originating signed-in LibreMiles session without blocking personal sync. If that session changes, the result cannot be reported by the new account. Guest activity does not submit a report.

The 90-day event row contains the partner, outcome, allowlisted error code and step, and bounded numeric app version. It does **not** include the Auth account ID, a vote key, a foreign key to `auth.users`, partner member ID, balance, email, IP address, device ID, raw response, or error message.

The ingest RPC reads the authenticated account ID from PostgREST claims and stores only `SHA-256(account ID + partner)` in a private vote table. That vote is **pseudonymous**: the raw UUID is not stored, but the hash still identifies the same account-and-partner pair while the row exists. The table keeps one current vote per account and partner for 24 hours. A later report from the same account replaces its previous vote. Identical retries within one minute are ignored. A narrower cap of 20 reports per hour applies **per account and partner**. A shared one-minute cap of 600 reports applies across all accounts and partners; the ingest RPC serializes that global count and write.

### Account linkage

The vote key is deterministic and is treated as account-linked data. The vote table is private and does not expose individual activity to public or client roles. The 90-day event table has no direct account identifier or vote key. Votes stop counting after 24 hours; expired rows are removed by scheduled cleanup.

### Disclosure and opt-out

The [public privacy policy](privacy.md) and in-app **Profile → Wallet privacy** disclose both records separately. Sharing is **off by default**. Opt-in is per account on this device, separate from Wallet sync. Turning it off revokes pending reports and stops future submissions on this device; it does not retract reports already sent. This narrows the original anonymous-only design in [#39](https://github.com/LibreMiles/libremiles/issues/39): raw reports are not directly identifying, but the deduplication vote is private and account-linked.

## How each partner’s status is calculated

```mermaid
flowchart TD
    Window["Current votes for one partner in the last 24 hours"] --> Enough{"At least 5 accounts?"}
    Enough -->|No| Unknown["Unknown · hide indicator"]
    Enough -->|Yes| Hourly["Return the hourly success rate"]
    Hourly --> Drop{"At least 5 votes updated in the last hour and hourly rate below 50%?"}
    Drop -->|Yes| Partial["Degraded"]
    Drop -->|No| Rate["Successful votes ÷ votes in 24 hours"]
    Rate -->|Below 50%| Down["Down"]
    Rate -->|One failure among five, or 90% or higher| Good["Operational"]
    Rate -->|Otherwise below 90% with at least two failures| Partial
    classDef hold stroke-width:1.5px
    classDef ok stroke-width:1.5px
    classDef warn stroke-width:1.5px
    classDef bad stroke-width:1.5px
    class Unknown hold
    class Good ok
    class Partial warn
    class Down bad
```

| Latest 24-hour result | Status shown |
| --- | --- |
| Fewer than 5 accounts | Unknown; hide the indicator |
| One failure among five, or 90% or higher | Operational |
| At least two failures and below 90% | Degraded |
| Hourly sample of at least 5 with hourly rate below 50%, while the 24-hour rate is still at least 50% | Degraded |
| Below 50% over 24 hours | Down |

Repeated varied failures from one account still count as one vote. That account cannot create or flip a verdict by itself. If four of five accounts successfully sync Air India, the rate is **80%** and the status stays **Operational**. Two failed accounts among five make the status **Degraded**. Ninety older successful votes plus ten recent failed votes keep the 24-hour rate at **90%**, but the hourly rate is **0%**, so the sharp drop is reported as **Degraded**.

Each window needs five distinct reporting accounts of its own. A smaller sample returns zero counts and no rate, even if the other window qualifies. Once the 24-hour window qualifies, the API returns the latest event and the last success within 90 days rounded down to the UTC hour, never the individual report time. The app labels these as community reports on both platforms. The label describes aggregated attempts, not whether this device can sync the partner.

**An advisory is not a page.** Opening or resolving an operator incident requires at least ten distinct reporting accounts in the window supporting the verdict. Degraded or Down must also have at least six unsuccessful accounts in that window. Two matching refreshes must be at least four minutes apart (Cron runs every five minutes); an intervening Unknown, insufficient quorum, or gap over 15 minutes resets confirmation. An incident action also requires agreement with the stabilized verdict. Repeated reads of one snapshot do not confirm it. These are account counts, not proof of distinct humans or an independently verified outage. Leave incident automation off until independently validated in staging.

## Retention

Report rows without a direct account identifier stay for 90 days. Pseudonymous votes stop counting after 24 hours. Permanent account deletion removes that account’s current votes without rewriting anonymous historical event rows. Without account deletion, votes stop counting after 24 hours. An hourly cleanup job deletes expired events and votes. Local CLI startup and hosted projects both schedule that job through pg_cron.

## Local bootstrap

A fresh local Supabase CLI start preloads `pg_cron`. The partner sync migration runs `CREATE EXTENSION pg_cron` and then schedules both jobs. Verify that path with `sh supabase/tests/run-partner-sync-status.sh`. The script allocates its own workdir, generates a unique `libremiles-sync-iso-…` project ID, and uses isolated ports. It does not accept a caller-supplied workdir, and it does not start, stop, or reset the existing `milesapp` stack.

Hosted projects still need Cron enabled before the migration. The hosted migration role cannot install `pg_cron`, and the migration fails closed until Cron is enabled.

## Enable partner sync status in production

1. Enable Supabase Cron on the intended target. The release workflow pins the CLI and explicitly targets the configured hosted project for the read-only preflight, migration preview, apply, and verification. If a pre-release database already applied the earlier account-ID schema, the preflight blocks deployment. Prepare a reviewed forward migration for that database; do not reset a data-bearing stack.
2. Verify the backend on separate staging before publication. Check that both Cron jobs are active, open the metrics index at `/functions/v1/partner-sync-monitor?view=html`, and verify known, sparse, stale, and unreachable states. A partner verdict is healthy only when evidence is current and Operational. Sparse evidence is **Unknown**; stale or unreachable infrastructure is **Unavailable**. Neither is recovery.
3. The Better Stack provisioner previews by default and provisions only a separate **infrastructure** keyword monitor and a public **Sync metrics** link. It refuses to write if legacy binary partner monitors exist. Review and retire those checks separately before rolling out this endpoint. See [Operations](operations.md#partner-sync-status-issue-39) for provisioning and incident handling.
4. Use the staging evidence checklist before enabling incident automation or publishing a mobile build. Verify real degradation, missing observations, a monitoring outage, and explicit recovery through the configured Better Stack and Slack routing. Synthetic tests do not send a real alert.

## Code and checks

The [event emitter](../apps/mobile/src/observability/syncStatusEmit.ts), [payload allowlist](../apps/mobile/src/observability/syncStatusPayload.ts), [status parser](../apps/mobile/src/observability/partnerSyncStatus.ts) and [database migration](../supabase/migrations/20261222220000_partner_sync_status.sql) define the flow. The [public privacy and paging migration](../supabase/migrations/20261224192541_partner_sync_public_privacy_and_paging.sql) separates the public display threshold from incident readiness. [Focused SQL checks](../supabase/tests/partner-sync-status.sql) run after the isolated CLI bootstrap. `node --test supabase/scripts/partner-sync-monitor.test.mjs` covers the public HTML index and partner pages, the infrastructure-only provisioner, and tri-state failure isolation with mocked outbound calls.
