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

The mobile app emits a report without waiting for the result. A failure in reporting does not block the personal sync. A signed-in, non-anonymous LibreMiles session is required. Guest activity does not submit a report.

The 90-day event row contains the partner, outcome, allowlisted error code and step, and bounded numeric app version. It does **not** include the Auth account ID, a vote key, a foreign key to `auth.users`, partner member ID, balance, email, IP address, device ID, raw response, or error message.

The ingest RPC reads the authenticated account ID from PostgREST claims and stores only `SHA-256(account ID + partner)` in a private vote table. That vote is **pseudonymous**: the raw UUID is not stored, but the hash still identifies the same account-and-partner pair while the row exists. The table keeps one current vote per account and partner for 24 hours. A later report from the same account replaces its previous vote. Identical retries within one minute are ignored. A narrower cap of 20 reports per hour applies **per account and partner**. A shared one-minute cap of 600 reports applies across all accounts and partners; the ingest RPC serializes that global count and write.

### Exact linkability

The vote key is a deterministic hash of the Auth account ID and partner. Anyone with access to the private vote table who also knows a specific account UUID can recompute the hash and read that account’s current 24-hour vote. The raw UUID is not stored. The 90-day event table cannot be joined back to an account. Vote rows expire after 24 hours.

### Disclosure and opt-out

Wallet privacy copy states the anonymous event fields, the 24-hour pseudonymous vote, and the default-on behavior. This release keeps community reports **on by default** for signed-in partner syncs and does **not** add an in-app opt-out toggle. Revisit an opt-out if a store policy or later review requires one.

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

Below five accounts, the API returns zero counts and withholds the rates and timestamps. Once the threshold is met, it returns the one-hour and 24-hour counts and rates, plus the last successful anonymous report within 90 days.

## Retention

Anonymous reports stay for 90 days. Pseudonymous vote rows expire after 24 hours. Account deletion does not rewrite historical anonymous events. An hourly cleanup job deletes expired events and votes. Local CLI startup and hosted projects both schedule that job through pg_cron.

## Local bootstrap

A fresh local Supabase CLI start preloads `pg_cron`. The partner sync migration runs `CREATE EXTENSION pg_cron` and then schedules both jobs. Verify that path with `sh supabase/tests/run-partner-sync-status.sh`. The script allocates its own workdir, generates a unique `libremiles-sync-iso-…` project ID, and uses isolated ports. It does not accept a caller-supplied workdir, and it does not start, stop, or reset the existing `milesapp` stack.

Hosted projects still need Cron enabled before the migration. The hosted migration role cannot install `pg_cron`, and the migration fails closed until Cron is enabled.

## Enable partner sync status in production

1. **Enable Supabase Cron** in the production project before applying the migrations. Confirm both jobs, `libremiles-partner-sync-monitor` and `libremiles-sync-events-prune`, are active after deploy.
2. **Deploy the backend.** Publish a stable GitHub release from `main` that includes the partner sync migrations and the `partner-sync-monitor` Edge Function. After a refresh, open `<SUPABASE_URL>/functions/v1/partner-sync-monitor?view=html` for the public metrics index. Each partner name is a clickable link to `<SUPABASE_URL>/functions/v1/partner-sync-monitor?partner=air-india&view=html`, which renders status, last successful sync, and the 24-hour percentage. Partner monitors look for `"partner_ok":true`. Degraded or Down clears that keyword and opens an incident. Pipeline failures keep `partner_ok` true and set `"infrastructure":"unavailable"`, so a separate infrastructure monitor alerts without marking every partner Down.
3. **Provision the public rows.** Set `SUPABASE_URL`, `BETTERSTACK_STATUS_PAGE_ID`, and `BETTERSTACK_API_TOKEN`. Optionally set `BETTERSTACK_OPS_POLICY_ID` to the Better Stack escalation policy that posts to `#ops`. Load secrets from the operator's secret store. Preview, then apply:

   ```sh
   node supabase/scripts/provision-partner-monitors.mjs
   node supabase/scripts/provision-partner-monitors.mjs --apply
   ```

   The provisioner lists monitors and status-page resources on the Better Stack v6 APIs, creates keyword monitors, and attaches history widgets. Keyword monitors use the documented 180-second `check_frequency`, a 300-second confirmation period, and a 300-second recovery period. When `BETTERSTACK_OPS_POLICY_ID` is set, create and update payloads send `escalation_policy_id`. A later run PATCHes an existing monitor when type, keyword, or those three timings drift, and also when a supplied escalation policy differs. A rerun without that variable omits the field and leaves existing `#ops` routing in place. Status-page resource `explanation` text is a tooltip, so visitors reach the metrics through the **Sync metrics** navigation link on a v2 status page, which opens the public HTML index. Connecting Slack `#ops` and creating the escalation policy remain external Better Stack setup.

4. **Verify alerts and public display.** Confirm the seven partner rows and the infrastructure row appear on the status page, and that **Sync metrics** opens the public index. A published status change waits for two consecutive matching refreshes. Better Stack checks every 180 seconds, waits five minutes of failing checks to open an incident, and waits five minutes of passing checks to resolve it. Integration tests mock the outbound Better Stack and monitor calls against that API contract; they do not post to Slack.
5. **Release and verify the mobile app** after the backend is ready. The community indicator appears once five accounts have a current vote for that partner within 24 hours.

See [Operations](operations.md#partner-sync-status-issue-39) for monitor behavior when reports become sparse or the endpoint fails.

## Code and checks

The [event emitter](../apps/mobile/src/observability/syncStatusEmit.ts), [payload allowlist](../apps/mobile/src/observability/syncStatusPayload.ts), [status parser](../apps/mobile/src/observability/partnerSyncStatus.ts) and [database migration](../supabase/migrations/20261222220000_partner_sync_status.sql) define the flow. [Focused SQL checks](../supabase/tests/partner-sync-status.sql) run after the isolated CLI bootstrap. `node --test supabase/scripts/partner-sync-monitor.test.mjs` covers the public HTML index and partner pages, contract-valid keyword create and PATCH payloads, degradation, recovery, and infrastructure isolation with mocked outbound calls.
