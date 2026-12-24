# Operations

Infrastructure inventory and locked operational decisions. Secret **names** only — values live in the respective secret stores, never in this repo.

**Cost rule:** LibreMiles is a free open-source project and must cost $0 to run. Enable a feature only if it is free for public repos / on free plans; flag any cost before committing.

```mermaid
flowchart TD
    Merge["Merge to main"] --> Patch["Auto-patch draft GitHub Release"]
    Merge --> Site["Website deploy if apps/website or its workflow changed"]
    Merge --> Docs["Handbook deploy if docs changed"]
    Patch --> Publish{"Release published?"}
    Publish -->|No| Wait["Draft only; backend unchanged"]
    Publish -->|Yes| Dry["supabase db push --dry-run"]
    Dry --> Apply["Apply migrations and Edge Functions"]
    Apply --> Verify["supabase migration list"]
    classDef public stroke-width:1.5px
    classDef hold stroke-width:1.5px
    classDef private stroke-width:1.5px
    classDef ok stroke-width:1.5px
    class Site,Docs public
    class Wait hold
    class Dry,Apply private
    class Verify ok
```

| Trigger | What ships |
| --- | --- |
| Merge to `main` | Draft patch release. Website if `apps/website` or its workflow changed. Handbook if docs changed. |
| Published GitHub Release | Production Supabase migrations, then Edge Functions when present. |
| Store accounts | TestFlight / Play internal later. Store production stays a manual promotion. **Planned.** |

Website and handbook deploys are **implemented**. Production Supabase deploy on published release is **implemented** as a workflow. Store builds are **planned**. Confirm applied production migrations from the release workflow rather than from a dated note in this page.

## Inventory

| Piece | Setup |
| --- | --- |
| Website | Cloudflare Pages in the separate LibreMiles account, `libremiles.com` + `www`. Local preview and page list: [Website](website.md). Deployed by [`.github/workflows/deploy-pages.yml`](../.github/workflows/deploy-pages.yml) on pushes to `main` touching `apps/website/**` or the workflow file, or by `workflow_dispatch`, using the GitHub `production` environment (`CLOUDFLARE_API_TOKEN` secret, `CLOUDFLARE_ACCOUNT_ID` variable). |
| Developer handbook | Cloudflare Pages Direct Upload project `libremiles-docs` in the same LibreMiles account. The [documentation workflow](documentation-site.md#publishing-on-cloudflare-pages) builds pull requests and deploys relevant pushes to `main`. |
| Backend | Supabase Free, Mumbai `ap-south-1`. See [architecture](architecture.md). |
| CI | [`.github/workflows/mobile.yml`](../.github/workflows/mobile.yml) and [`design.yml`](../.github/workflows/design.yml) on PRs/pushes; [`supabase-health.yml`](../.github/workflows/supabase-health.yml) checks Auth health daily. Dependabot weekly. |
| Community | X [@libremiles](https://x.com/libremiles) · Reddit [r/LibreMiles](https://www.reddit.com/r/LibreMiles/) · Slack [libremiles.slack.com](https://libremiles.slack.com). Slack `#developers` gets GitHub issues, pulls, releases and discussions only. |

## Auto-patch releases (locked 21 Dec 2026)

Every PR merge to `main` (including docs/website) triggers [`.github/workflows/auto-patch-release.yml`](../.github/workflows/auto-patch-release.yml):

1. Patch version is bumped in `apps/mobile/app.json` (`expo.version`, the source of truth, starting at 0.1.0) and mirrored to `apps/mobile/package.json`. Minor/major bumps are manual edits in a PR; the next merge patches from there.
2. `github-actions[bot]` commits the bump with `[skip ci]`, tags `vX.Y.Z`, and creates/updates a **draft** GitHub Release with generated notes. Bot-loop, stale-commit and already-tagged guards prevent double bumps; runs queue, never cancel.
3. The static website and handbook can deploy independently on merge. **Publishing the release is the gate** for the backend and app: Supabase deploy now; TestFlight / Play internal later once store accounts exist; store production rollout stays a manual promotion of the tested build. Prereleases deploy nothing.

## Production deploys — release-triggered (locked 21 Dec 2026)

Production Supabase changes ship **only when a GitHub Release is published**:

- GitHub Actions runs on `release: [published]`; prereleases are skipped; `workflow_dispatch` is the manual fallback. The [deploy workflow](../.github/workflows/deploy-supabase.yml) verifies the release commit is on `main`, previews pending migrations (`supabase db push --dry-run`), applies them, deploys Edge Functions when present, and verifies with `supabase migration list`.
- Merges to `main` and tag pushes alone do not deploy Supabase. Hotfixes ship as patch releases.
- Supabase's built-in GitHub integration is **intentionally disabled** — it only supports deploy-on-merge, with no release trigger. Leave it unconnected.
- Credentials live in the GitHub `production` environment: `SUPABASE_ACCESS_TOKEN` (scoped token: this project only, read-only settings/API keys, Edge Functions read-write), `SUPABASE_DB_PASSWORD` (used by `db push` over direct Postgres), and variable `SUPABASE_PROJECT_ID`.
- After a published release, confirm the applied versions with `supabase migration list`. The first published release applies the pending files in `supabase/migrations/`.
- Publishing the same release also builds the Android APK and attaches it
  (plus a SHA-256 checksum) to the release via
  `.github/workflows/release-apk.yml`. Release signing uses the
  `ANDROID_KEYSTORE_*` secrets in the `production` environment; without
  them the APK is debug-signed and labelled as such. See
  [Android APK releases](android-release.md).

## Observability — locked, implementation started (21 Dec 2026)

One place for errors, uptime, heartbeats, alerts and status: **Better Stack free** (EU region), fed by the Sentry SDK (scrubbed, no replay/tracing/analytics) from mobile, extension and Edge Functions. Supabase native logs remain the backend investigation tool. Supabase Log Drains were rejected ($60/drain/month, Pro-only). Tracked in issue #34; full decision on the [wiki](https://github.com/LibreMiles/libremiles/wiki/Observability).

Mobile step 1 is **implemented**: `@sentry/react-native` (Expo config plugin in `app.json`), root error boundary, and an allowlist `beforeSend` scrubber ([`scrubEvent.ts`](../apps/mobile/src/observability/scrubEvent.ts), with [redaction tests](../apps/mobile/src/__tests__/scrubEvent.test.ts)) that keeps only service/environment/release/platform/error-code style fields and drops balances, member IDs, emails, tokens, URL query strings and page content. Errors only: `tracesSampleRate: 0`, no profiling, replay, screenshots or breadcrumbs.

The SDK initialises **only when `EXPO_PUBLIC_SENTRY_DSN` is set** at build time; no DSN is committed to this repo, so builds without it send nothing. Remaining operational setup: create the Better Stack account (EU region, free), create the mobile error application, set quota alerts at 50% and 80%, add Slack/email alerts to a private ops channel, and provide the DSN via build environment or secrets. Extension, Edge Functions, monitors and heartbeats are **planned** later steps of issue #34.

Public status page: [status.libremiles.com](https://status.libremiles.com) (fallback: [libremiles.betteruptime.com](https://libremiles.betteruptime.com)).

## Funding

Donations only — no ads, no paywall — with lifetime supporter badges and an opt-in leaderboard. Detail on the [wiki](https://github.com/LibreMiles/libremiles/wiki/Funding).

## Partner sync status (issue #39)

**Unreleased** on this branch. After a partner sync, signed-in users' apps submit the partner slug, outcome, allowlisted error code and step, and numeric release version to `sync_event_ingest_v1()`. The 90-day event row is anonymous. The ingest RPC stores only a SHA-256 of the Auth account ID and partner in a private 24-hour pseudonymous vote table. Anyone who knows that account UUID can recompute the hash and read the current vote. The narrower 20/hour cap is per account and partner. The shared 600/min cap is serialized across all reporters. Reports contain no balance, partner member ID, email, IP address, or device ID. Community reporting stays on by default; this release has no opt-out toggle. Local CLI startup creates `pg_cron` and schedules both jobs. Hosted projects still enable Cron before this migration.

`sync_status_v1()` counts one current vote per account per partner. The status stays unknown until five accounts have a vote within 24 hours. Repeated varied failures from one account cannot create or flip a verdict. One failed account among five stays operational. Two or more failed accounts below 90% degrade the partner. A 24-hour rate below 50% is down. The RPC also returns the hourly rate and marks a sharp hourly drop as degraded, including 90 older successful votes and 10 recent failed votes.

### Better Stack partner monitors

The app shows Operational, Degraded or Down from `sync_status_v1()` on Add Account and Account Details. Unknown results are hidden. A five-minute refresh records each partner's published result after hysteresis. A status change waits for two consecutive matching checks. Fewer than five accounts in the rolling 24-hour window keeps the previous known result for at most 15 minutes, then publishes Unknown.

Partner monitors are keyword checks for `"partner_ok":true`. Degraded and Down clear that keyword, so Better Stack can alert and later resolve on recovery. The public HTML index at `/functions/v1/partner-sync-monitor?view=html` links each partner page, which renders last success and the 24-hour percentage. A pipeline failure keeps partner `partner_ok` true and fails a separate infrastructure monitor that looks for `"infrastructure":"ok"`. Optional `BETTERSTACK_OPS_POLICY_ID` is sent as `escalation_policy_id`. A rerun without that variable omits the field and keeps any existing policy. Connecting Slack remains an external Better Stack step.

After deploying the migrations and Edge Function, set `SUPABASE_URL`, `BETTERSTACK_STATUS_PAGE_ID` and a team-scoped `BETTERSTACK_API_TOKEN` in the provisioner's environment. Run the provisioner without arguments to preview additions, then pass `--apply` to create the monitors and attach the rows. The script lists existing monitors and status-page resources with the Better Stack v6 APIs, reuses monitors by endpoint URL, and PATCHes a monitor when type, keyword, `check_frequency`, `confirmation_period`, or `recovery_period` drifts. It compares `escalation_policy_id` only when `BETTERSTACK_OPS_POLICY_ID` is supplied. Keyword monitors check every 180 seconds. On a v2 status page it adds a **Sync metrics** navigation link to the public HTML index, because resource explanation text is only a tooltip. Keep the token in the operator's secret store. It is only needed for provisioning.

```sh
node supabase/scripts/provision-partner-monitors.mjs
node supabase/scripts/provision-partner-monitors.mjs --apply
```

Better Stack handles incident notifications and resolution with the team's configured routing. See [Monitor creation](https://betterstack.com/docs/uptime/api/create-a-new-monitor/) and [Status page resources](https://betterstack.com/docs/uptime/api/create-a-new-status-page-resource/).
