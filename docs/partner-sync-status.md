# Partner sync and community status

**Unreleased** on this branch. The ingest, aggregate, and in-app indicator are in this checkout. Publishing those statuses to Better Stack is **planned**.

The Wallet records when a member last synced their own account. The community indicator answers a different question — how often have recent syncs succeeded for this partner across LibreMiles accounts?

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
        Ingest["sync_event_ingest_v1"] --> Validate["Validate and deduplicate"]
        Validate --> Events[("Private sync reports")]
        Events --> Aggregate["sync_status_v1"]
        Events --> Cleanup["Hourly cleanup after 90 days"]
    end
    Report --> Ingest
    Aggregate -->|Known status| App["Add Account and Account Details"]
    Aggregate -.-> Publisher["Planned Better Stack publisher"]
    Publisher -.-> Page["Public status page"]
    Publisher -.-> Alerts["Slack and email alerts"]
    classDef ok stroke-width:1.5px
    classDef bad stroke-width:1.5px
    classDef private stroke-width:1.5px
    classDef public stroke-width:1.5px
    classDef planned stroke-width:1.5px
    class Save ok
    class Keep bad
    class Cloud,Ingest,Validate,Events,Aggregate,Cleanup private
    class App public
    class Publisher,Page,Alerts planned
```

Solid arrows show the implemented flow. Dashed arrows show planned publishing and alerts. The [mobile indicator](../apps/mobile/src/components/PartnerSyncStatusLine.tsx) caches the aggregate for five minutes and hides unknown results.

The partner WebView and LibreMiles Auth are separate sessions. The adapter validates the partner observation and checks the linked membership before saving it. Failures and mismatches preserve the last good Wallet state. For the personal Wallet path, matching, cloud sync, retries and unlinking, see [Wallet and partner sync](wallet-sync.md).

## What a report contains

The mobile app emits a report without waiting for the result. A failure in reporting does not block the personal sync. A signed-in, non-anonymous LibreMiles session is required. Guest activity does not submit a report. Reports contain the partner, outcome, allowlisted error code and step, and bounded numeric app version. PostgREST supplies the authenticated account ID, which is stored in the private report table for deduplication. No partner member ID, balance, email, IP address, device ID, raw response or error message is included in the report.

The ingest RPC serializes submissions per account and partner. An identical consecutive report within one minute is ignored. A global one-minute write guard also limits ingest. The latest report from each account contributes one vote for that partner over 24 hours. Reports are app-provided outcomes, so account authentication does not establish that a partner sync actually occurred.

## How each partner’s status is calculated

```mermaid
flowchart TD
    Window["Reports for one partner in the last 24 hours"] --> Latest["Keep the latest outcome per account"]
    Latest --> Enough{"At least 5 distinct accounts?"}
    Enough -->|No| Unknown["Unknown · hide indicator"]
    Enough -->|Yes| Rate["Successful accounts ÷ reporting accounts"]
    Rate -->|90% or higher| Good["Operational"]
    Rate -->|50% to below 90%| Partial["Degraded"]
    Rate -->|Below 50%| Down["Down"]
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
| Fewer than 5 distinct accounts | Unknown; hide the indicator |
| 90% or higher success | Operational |
| 50% to below 90% | Degraded |
| Below 50% | Down |

For example, if four of five accounts successfully sync Air India, the rate is **80% (Degraded)**. If the fifth account retries successfully, its success replaces its failure. The rate becomes **100% (Operational)**. Repeated failures from one account still count once.

Below five accounts, the API returns zero counts and withholds the rate and timestamps. The public aggregate exposes one-hour and 24-hour counts based on each account's latest report in the 24-hour window. Once the threshold is met, it also exposes the last successful report within 90 days. The app shows this community status separately from the user's own sync time.

## Retention and deployment

Deleting a LibreMiles Auth account cascades to its reports. An hourly pg_cron job invokes the restricted pruning function to delete reports older than 90 days. Supabase Cron must be enabled before applying the migration. [Operations](operations.md#partner-sync-status-issue-39) covers deployment and the planned Better Stack publisher. The publisher is a follow-up, so the current implementation does not publish these statuses to Better Stack.

## Code and checks

The [event emitter](../apps/mobile/src/observability/syncStatusEmit.ts), [payload allowlist](../apps/mobile/src/observability/syncStatusPayload.ts), [status parser](../apps/mobile/src/observability/partnerSyncStatus.ts) and [database migration](../supabase/migrations/20261222220000_partner_sync_status.sql) define the flow. [Focused SQL checks](../supabase/tests/partner-sync-status.sql) exercise access, deduplication, aggregation and retention in a disposable migrated database. Mobile unit tests cover the payload and status labels.
