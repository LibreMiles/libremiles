# Operations

Infrastructure inventory and locked operational decisions. Secret **names** only — values live in the respective secret stores, never in this repo.

**Cost rule:** LibreMiles is a free open-source project and must cost $0 to run. Enable a feature only if it is free for public repos / on free plans; flag any cost before committing.

```mermaid
flowchart TD
    Manual["Manual Release workflow"] --> Patch["Bump PR -> tag + draft GitHub Release"]
    Merge --> Site["Website deploy if apps/website or its workflow changed"]
    Merge --> Docs["Handbook deploy if docs changed"]
    Patch --> Wait["Draft only; backend unchanged"]
    Wait -->|APK beta: owner approves exact tagged deploy after staging QA| Dry["Preview production migrations"]
    Wait -->|Stable release published| Dry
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
| Merge to `main` | Website if `apps/website` or its workflow changed. Handbook if docs changed. |
| Published stable GitHub Release | Production Supabase migrations, then Edge Functions when present. A prerelease skips this automatic deployment. |
| Owner-approved manual Deploy Supabase | For the Android APK beta use the exact smoke-tested tag after staging QA, before publication. |
| Store accounts | TestFlight / Play internal later. Store production stays a manual promotion. **Planned.** |

Website and handbook deploys are **implemented**. Production Supabase deploy on stable release publication or manual dispatch is **implemented**. Store builds are **planned**. Confirm applied production migrations from the release workflow rather than from a dated note in this page.

## Inventory

| Piece | Setup |
| --- | --- |
| Website | Cloudflare Pages in the separate LibreMiles account, `libremiles.com` + `www`. Local preview and page list: [Website](website.md). Deployed by [`.github/workflows/deploy-pages.yml`](../.github/workflows/deploy-pages.yml) on pushes to `main` touching `apps/website/**` or the workflow file, or by `workflow_dispatch`, using the GitHub `production` environment (`CLOUDFLARE_API_TOKEN` secret, `CLOUDFLARE_ACCOUNT_ID` variable). |
| Developer handbook | Cloudflare Pages Direct Upload project `libremiles-docs` in the same LibreMiles account. The [documentation workflow](documentation-site.md#publishing-on-cloudflare-pages) builds pull requests and deploys relevant pushes to `main`. |
| Backend | Supabase Free, Mumbai `ap-south-1`. See [architecture](architecture.md). |
| CI | [Database CI](../.github/workflows/database-ci.yml) through the [required gate](required-gate.md) on relevant PRs and merge-queue revisions, and on pushes to `main`; [Mobile](../.github/workflows/mobile.yml), [Design](../.github/workflows/design.yml), and the handbook on relevant changes. [Android Maestro smoke](native-release-testing.md) runs nightly on `main`, on demand, and on the exact merged release commit before its tag/draft. It is not a PR or merge-queue check. [Supabase health](../.github/workflows/supabase-health.yml) checks Auth daily. Dependabot checks dependencies weekly, including the database test package. |
| Community | X [@libremiles](https://x.com/libremiles) · Reddit [r/LibreMiles](https://www.reddit.com/r/LibreMiles/) · Discord [discord.gg/juvyAdwPMd](https://discord.gg/juvyAdwPMd). |

## Manual releases (changed 25 Dec 2026)

Merging to `main` no longer bumps the version or creates a tag/release.
(The old auto-patch-on-merge workflow pushed directly to `main`, which the
required gate + merge queue now correctly block, and tagging every merge
was noise.) To cut a release:

1. **Actions → Release - manual version bump, tag and draft → Run workflow**,
   select `main` and pick patch/minor/major. [`.github/workflows/release.yml`](../.github/workflows/release.yml)
   bumps `apps/mobile/app.json` (`expo.version`, the source of truth) and
   mirrors it to `apps/mobile/package.json` on a `release/vX.Y.Z` branch,
   opens a bump PR, and enables auto-merge so it passes the required gate
   and merge queue like any other PR.
2. When that PR merges, the workflow runs the Android guest and Wallet smoke jobs
   on the exact merge commit. Only after they pass does it tag that commit
   `vX.Y.Z` and create a **draft** GitHub Release with generated notes.
   If smoke fails, the bump stays on `main` without a tag or draft. Investigate,
   then rerun the failed Release workflow on that same commit.
3. The static website and handbook still deploy independently on merge.
   For the GitHub APK beta follow the [candidate build and verification runbook](android-release.md). The owner approves a manual exact-tag backend deployment after staging QA, verifies the unchanged production APK privately, then publishes a prerelease. Prerelease publication does not deploy again; stable publication can.

The bump PR is opened with the `PROJECT_TOKEN` secret when configured
(PRs opened with the default `GITHUB_TOKEN` do not trigger `pull_request`
workflows, so the required gate would never run). `PROJECT_TOKEN` therefore
also needs repository **Contents: read and write** and **Pull requests:
read and write**, on top of its Kanban Projects permissions.

## Production backend deploys

Production Supabase changes ship on stable release publication or an explicitly authorized manual workflow run:

- GitHub Actions runs on `release: [published]`; prereleases are skipped; `workflow_dispatch` is the manual fallback. The [deploy workflow](../.github/workflows/deploy-supabase.yml) checks main ancestry when the ref is a tag (select the exact release tag for the APK beta), previews pending migrations (`supabase db push --remote --dry-run`), applies them, deploys Edge Functions when present, and verifies with `supabase migration list --remote`. The CLI is pinned to 3.8.0; the actual workflow passes the configured project ref explicitly on every hosted command. The read-only partner sync preflight checks Cron and refuses earlier preview schemas.
- Merges to `main` and tag pushes alone do not deploy Supabase. Hotfixes ship as patch releases.
- Supabase's built-in GitHub integration is **intentionally disabled** — it only supports deploy-on-merge, with no release trigger. Leave it unconnected.
- Credentials live in the GitHub `production` environment: `SUPABASE_ACCESS_TOKEN` (scoped token: this project only, read-only settings/API keys, Edge Functions read-write), `SUPABASE_DB_PASSWORD` (used by `db push` over direct Postgres), and variable `SUPABASE_PROJECT_ID`.
- After a published release, confirm the applied versions with `supabase migration list`. The first published release applies the pending files in `supabase/migrations/`.
- Publishing does not currently build or attach an Android APK automatically.
  The smoke APK uses synthetic data, is not a distribution build, and is
  never uploaded. See [Android APK releases](android-release.md) for the
  manual signed build and verification steps.

## Observability — locked, implementation started (21 Dec 2026)

One place for errors, uptime, heartbeats, alerts and status: **Better Stack free** (EU region), fed by the Sentry SDK (scrubbed, no replay/tracing/analytics) from mobile, extension and Edge Functions. Supabase native logs remain the backend investigation tool. Supabase Log Drains were rejected ($60/drain/month, Pro-only). Tracked in issue #34; full decision on the [wiki](https://github.com/LibreMiles/libremiles/wiki/Observability).

Mobile step 1 is **implemented**: `@sentry/react-native` (Expo config plugin in `app.json`), root error boundary, and an allowlist `beforeSend` scrubber ([`scrubEvent.ts`](../apps/mobile/src/observability/scrubEvent.ts), with [redaction tests](../apps/mobile/src/__tests__/scrubEvent.test.ts)) that keeps only service/environment/release/platform/error-code style fields and drops balances, member IDs, emails, tokens, URL query strings and page content. Errors only: `tracesSampleRate: 0`, no profiling, replay, screenshots or breadcrumbs.

The SDK initialises **only when `EXPO_PUBLIC_SENTRY_DSN` is set** at build time; no DSN is committed to this repo, so builds without it send nothing. Remaining operational setup: create the Better Stack account (EU region, free), create the mobile error application, set quota alerts at 50% and 80%, add Slack/email alerts to a private ops channel, and provide the DSN via build environment or secrets. Extension, Edge Functions, monitors and heartbeats are **planned** later steps of issue #34.

Public status page: [status.libremiles.com](https://status.libremiles.com) (fallback: [libremiles.betteruptime.com](https://libremiles.betteruptime.com)).

## Funding

Donations only — no ads, no paywall — with lifetime supporter badges and an opt-in leaderboard. Detail on the [wiki](https://github.com/LibreMiles/libremiles/wiki/Funding).

## Partner sync status (issue #39)

**Unreleased** on this branch. [Community sync reports](partner-sync-status.md) are opt-in for the signed-in account on this device and do not control Wallet sync. See the [privacy policy](privacy.md) for the 90-day event and separate private 24-hour pseudonymous vote.

Local CLI startup creates `pg_cron` and schedules analysis and retention. Hosted projects must enable Cron before release. The read-only deployment preflight rejects earlier local preview schemas that reused the partner migration IDs: if one is present on a shared target, apply a reviewed forward migration rather than resetting data. A fresh disposable local project is appropriate for rehearsals.

### Better Stack infrastructure and incident handling

The public HTML index at `/functions/v1/partner-sync-monitor?view=html` links partner pages with community status, last success and the 24-hour percentage. Unknown and Unavailable are not evidence of recovery. For partner JSON, `partner_ok` is `true` only for known Operational, `false` for known Degraded/Down, and `null` for sparse, stale or unavailable evidence.

The provisioner creates or reconciles one **infrastructure** check and adds the **Sync metrics** link. It will stop before writes if it sees a legacy binary partner check, which could silently resolve a real incident when telemetry is lost or mark every partner down when the shared endpoint is unavailable. Have an operator retire those checks explicitly. The infrastructure check verifies the freshness of snapshots for all seven programs and can be routed to an approved policy.

Load secrets from the operator's secret store. Set `SUPABASE_URL`, `BETTERSTACK_STATUS_PAGE_ID`, `BETTERSTACK_API_TOKEN`, and optionally `BETTERSTACK_OPS_POLICY_ID` for the infrastructure policy. Preview before applying:

```sh
node supabase/scripts/provision-partner-monitors.mjs
node supabase/scripts/provision-partner-monitors.mjs --apply
```

Verify through separate staging and real routing before relying on alerts. A status transition or network fault in a mock is not proof that Slack `#ops` received the correct notification.

For partner incidents, use the separate reconciler on a single trusted operator host. Dry-run is the default and makes only reads. It only handles exact, app-owned incidents in the selected team and escalation policy. It opens incidents on confirmed Degraded/Down evidence and resolves them only after confirmed Operational evidence. Confirmation requires ten distinct reporting accounts in the relevant window (including six failures for an adverse verdict) and two agreeing refreshes at least four minutes apart. Polling one snapshot twice is not confirmation. A five-account community advisory alone cannot change an incident. Unknown, pending changes, malformed data, or an infrastructure failure leave incidents alone.

Set the exact HTTPS Supabase project URL, a Better Stack team-scoped token, `BETTERSTACK_TEAM_ID` (for example `t123`), and the numeric `BETTERSTACK_OPS_POLICY_ID`. Apply also requires `BETTERSTACK_REQUESTER_EMAIL` for the operator-approved incident identity.

```sh
node supabase/scripts/reconcile-partner-incidents.mjs --partner indigo
# Only after approval and successful staging rehearsal:
node supabase/scripts/reconcile-partner-incidents.mjs --partner indigo --apply
```

Do not schedule this against the production team until the staging incident and recovery reach the intended Slack channel. Avoid concurrent apply runs and review the actual incident state before retrying any timed-out write. See Better Stack’s [incident creation](https://betterstack.com/docs/uptime/api/create-a-new-incident/) and [resolution](https://betterstack.com/docs/uptime/api/resolve-an-ongoing-incident/) API references.
