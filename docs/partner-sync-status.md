# Partner sync and community status

**Unreleased** on this branch. The ingest, aggregate, and in-app indicator are in this checkout. The Better Stack monitors and public rows require production setup.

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
    class Cloud,Ingest,Validate,Events,Aggregate,Cleanup private
    class App public
    class Publisher,Page,Alerts planned
```

Solid arrows show the implemented flow. Dashed arrows show Better Stack checks and incident routing. The [mobile indicator](../apps/mobile/src/components/PartnerSyncStatusLine.tsx) caches the aggregate for five minutes and hides unknown results.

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

## Retention

Deleting a LibreMiles Auth account cascades to its reports. An hourly pg_cron job invokes the restricted pruning function to delete reports older than 90 days.

## Enable partner sync status in production

1. **Enable Supabase Cron** in the production project before applying the migrations. The feature uses Cron to refresh monitor results every five minutes and prune old reports hourly.
2. **Deploy the backend.** Publish a stable GitHub release from `main` that includes the partner sync migrations and the `partner-sync-monitor` Edge Function. Confirm the [Deploy Supabase workflow](../.github/workflows/deploy-supabase.yml) succeeds and both Cron jobs, `libremiles-partner-sync-monitor` and `libremiles-sync-events-prune`, are active. After a refresh, call `<SUPABASE_URL>/functions/v1/partner-sync-monitor?partner=air-india` and verify it returns a partner and status. HTTP 502 indicates an unavailable endpoint or stale snapshot. HTTP 503 with `status: down` indicates the partner is Down.
3. **Provision the public rows.** Set `SUPABASE_URL` to the production project URL, `BETTERSTACK_STATUS_PAGE_ID` to the numeric ID for [status.libremiles.com](https://status.libremiles.com/), and `BETTERSTACK_API_TOKEN` to a team token with write access to monitors and status pages. Load the token from the operator's secret store. From the repository root, preview the additions, then apply them.

   ```sh
   node supabase/scripts/provision-partner-monitors.mjs
   node supabase/scripts/provision-partner-monitors.mjs --apply
   ```

4. **Verify alerts and public display.** Confirm all seven partner rows appear on the status page and the monitors belong to the team with the intended notification routing. Verify incident creation and resolution against a staging monitor before relying on production alerts. The monitor checks every five minutes. Better Stack requires five minutes of failing checks to open an incident and five minutes of passing checks to resolve it. The public rows reflect monitor availability. The app also shows Degraded.
5. **Release and verify the mobile app** after the backend is ready. With a signed-in account, complete a partner sync and confirm the report reaches Supabase. Check Add Account and Account Details on the production build. The community indicator appears once five distinct accounts have reported for that partner within 24 hours. Until then, the app hides the indicator and the public monitor passes if it has no previous known result.

See [Operations](operations.md#partner-sync-status-issue-39) for monitor behavior when reports become sparse or the endpoint fails.

## Code and checks

The [event emitter](../apps/mobile/src/observability/syncStatusEmit.ts), [payload allowlist](../apps/mobile/src/observability/syncStatusPayload.ts), [status parser](../apps/mobile/src/observability/partnerSyncStatus.ts) and [database migration](../supabase/migrations/20261222220000_partner_sync_status.sql) define the flow. [Focused SQL checks](../supabase/tests/partner-sync-status.sql) exercise access, deduplication, aggregation and retention in a disposable migrated database. Mobile unit tests cover the payload and status labels.
