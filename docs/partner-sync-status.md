# Partner sync and community status

Partner sync updates an individual's local Wallet. Community status summarizes reported sync outcomes across signed-in LibreMiles accounts. The two paths have different data and purposes.

```mermaid
flowchart TD
    Member["Member signs in at partner"] --> Adapter["On-device partner adapter"]
    Adapter -->|Valid observation| Wallet["Personal Wallet"]
    Wallet -->|Owner-scoped queue| Cloud["Private cloud Wallet"]
    Adapter -->|Failure| Report["Outcome report"]
    Wallet -->|Successful partner save| Report
    Report -->|Signed-in LibreMiles account| Ingest["sync_event_ingest_v1"]
    Ingest --> Private["Private sync reports"]
    Private -->|Latest report per account, 24 hours| Aggregate["sync_status_v1"]
    Aggregate -->|At least five accounts| App["Community status in app"]
    Private -->|Hourly job| Retention["Delete reports older than 90 days"]
    Aggregate -.->|Planned| Publisher["Better Stack publisher"]
```

The partner WebView and LibreMiles Auth are separate sessions. The adapter validates the partner observation and checks the linked membership before saving it. Failures and mismatches preserve the last good Wallet state. For the personal Wallet path, matching, cloud sync, retries and unlinking, see [Wallet and partner sync](wallet-sync.md).

## Report and aggregate

The mobile app emits a report without waiting for the result. A failure in reporting does not block the personal sync. A signed-in, non-anonymous LibreMiles session is required. Guest activity does not submit a report. Reports contain the partner, outcome, allowlisted error code and step, and bounded numeric app version. PostgREST supplies the authenticated account ID, which is stored in the private report table for deduplication. No partner member ID, balance, email, IP address, device ID, raw response or error message is included in the report.

The ingest RPC serializes submissions per account and partner. An identical consecutive report within one minute is ignored. A global one-minute write guard also limits ingest. The latest report from each account contributes one vote for that partner over 24 hours. Reports are app-provided outcomes, so account authentication does not establish that a partner sync actually occurred.

| Reports from distinct accounts in 24 hours | Public status |
| --- | --- |
| Fewer than five | Unknown. Counts and timestamps are suppressed. |
| At least five, success rate at least 90% | Operational |
| At least five, success rate at least 50% and below 90% | Degraded |
| At least five, success rate below 50% | Down |

The public aggregate exposes one-hour and 24-hour counts based on each account's latest report in the 24-hour window. Once the threshold is met, it also exposes the last successful report within 90 days. The app shows this community status separately from the user's own sync time.

## Retention and deployment

Deleting a LibreMiles Auth account cascades to its reports. An hourly pg_cron job invokes the restricted pruning function to delete reports older than 90 days. Supabase Cron must be enabled before applying the migration. [Operations](operations.md#partner-sync-status-issue-39) covers deployment and the planned Better Stack publisher. The publisher is a follow-up, so the current implementation does not publish these statuses to Better Stack.

## Code and checks

The [event emitter](../apps/mobile/src/observability/syncStatusEmit.ts), [payload allowlist](../apps/mobile/src/observability/syncStatusPayload.ts), [status parser](../apps/mobile/src/observability/partnerSyncStatus.ts) and [database migration](../supabase/migrations/20261222220000_partner_sync_status.sql) define the flow. [Focused SQL checks](../supabase/tests/partner-sync-status.sql) exercise access, deduplication, aggregation and retention in a disposable migrated database. Mobile unit tests cover the payload and status labels.
