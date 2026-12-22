# Operations

Infrastructure inventory and locked operational decisions. Secret **names**
only — values live in the respective secret stores, never in this repo.

**Cost rule:** LibreMiles is a free open-source project and must cost $0 to
run. Enable a feature only if it is free for public repos / on free plans;
flag any cost before committing.

## Inventory

| Piece | Setup |
| --- | --- |
| Website | Cloudflare Pages (separate LibreMiles account), `libremiles.com` + `www`. Deployed by `.github/workflows/deploy-pages.yml` on pushes to `main` touching `apps/website/**`, using the GitHub `production` environment (`CLOUDFLARE_API_TOKEN` secret, `CLOUDFLARE_ACCOUNT_ID` variable). |
| Backend | Supabase Free, Mumbai `ap-south-1`. See [architecture](architecture.md). |
| CI | `.github/workflows/mobile.yml` and `design.yml` on PRs/pushes; `supabase-health.yml` checks Auth health daily. Dependabot weekly. |
| Community | X [@libremiles](https://x.com/libremiles) · Reddit [r/LibreMiles](https://www.reddit.com/r/LibreMiles/) · Slack [libremiles.slack.com](https://libremiles.slack.com). Slack `#developers` gets GitHub issues, pulls, releases and discussions only. |

## Auto-patch releases (locked 21 Dec 2026)

Every PR merge to `main` (including docs/website) triggers
`.github/workflows/auto-patch-release.yml`:

1. Patch version is bumped in `apps/mobile/app.json` (`expo.version`, the
   source of truth, starting at 0.1.0) and mirrored to
   `apps/mobile/package.json`. Minor/major bumps are manual edits in a PR;
   the next merge patches from there.
2. `github-actions[bot]` commits the bump with `[skip ci]`, tags `vX.Y.Z`,
   and creates/updates a **draft** GitHub Release with generated notes.
   Bot-loop, stale-commit and already-tagged guards prevent double bumps;
   runs queue, never cancel.
3. Nothing deploys on merge. **Publishing the release is the gate** (see
   below): Supabase deploy now; TestFlight / Play internal later once store
   accounts exist; store production rollout stays a manual promotion of the
   tested build. Prereleases deploy nothing.

## Production deploys — release-triggered (locked 21 Dec 2026)

Production Supabase changes ship **only when a GitHub Release is published**:

- GitHub Actions runs on `release: [published]`; prereleases are skipped;
  `workflow_dispatch` is the manual fallback. The workflow verifies the
  release commit is on `main`, previews pending migrations
  (`supabase db push --dry-run`), applies them, deploys Edge Functions, and
  verifies with `supabase migration list`. (PR #35.)
- Merges to `main` and tag pushes alone deploy nothing. Hotfixes ship as
  patch releases.
- Supabase's built-in GitHub integration is **intentionally disabled** — it
  only supports deploy-on-merge, with no release trigger. Leave it
  unconnected.
- Credentials live in the GitHub `production` environment:
  `SUPABASE_ACCESS_TOKEN` (scoped token: this project only, read-only
  settings/API keys, Edge Functions read-write), `SUPABASE_DB_PASSWORD`
  (used by `db push` over direct Postgres), and variable
  `SUPABASE_PROJECT_ID`.
- As of 21 Dec 2026 no migrations are applied to production yet; the first
  published release applies the pending ones in `supabase/migrations/`.

## Observability — locked, implementation started (21 Dec 2026)

One place for errors, uptime, heartbeats, alerts and status:
**Better Stack free** (EU region), fed by the Sentry SDK (scrubbed, no
replay/tracing/analytics) from mobile, extension and Edge Functions.
Supabase native logs remain the backend investigation tool. Supabase Log
Drains were rejected ($60/drain/month, Pro-only). Tracked in issue #34;
full decision on the
[wiki](https://github.com/LibreMiles/libremiles/wiki/Observability).

Mobile step 1 is in code: `@sentry/react-native` (Expo config plugin in
`app.json`), root error boundary, and an allowlist `beforeSend` scrubber
(`apps/mobile/src/observability/scrubEvent.ts`, with redaction tests) that
keeps only service/environment/release/platform/error-code style fields and
drops balances, member IDs, emails, tokens, URL query strings and page
content. Errors only: `tracesSampleRate: 0`, no profiling, replay,
screenshots or breadcrumbs.

The SDK initialises **only when `EXPO_PUBLIC_SENTRY_DSN` is set** at build
time; no DSN is committed to this repo, so builds without it send nothing.
Still pending Ashish: create the Better Stack account (EU region, free, no
card if possible), create the mobile error application, set quota alerts at
50%/80%, add Slack/email alerts to a private ops channel, and provide the
DSN via build environment/secrets. Extension, Edge Functions, monitors and
heartbeats follow in later steps of issue #34.

Public status page: [status.libremiles.com](https://status.libremiles.com) (fallback: [libremiles.betteruptime.com](https://libremiles.betteruptime.com)).

## Funding

Donations only — no ads, no paywall — with lifetime supporter badges and an
opt-in leaderboard. Detail on the
[wiki](https://github.com/LibreMiles/libremiles/wiki/Funding).

## Partner sync status (issue #39)

On partner sync success/failure the app fire-and-forget calls
`sync_event_ingest_v1` with only partner slug, outcome, stable error code,
sync step and app version. No user id, balance, member id, email, IP or
device id is stored (`public.sync_events`, 90-day retention via
`sync_events_prune_v1()`; schedule with pg_cron when enabled).
`sync_status_v1()` aggregates per partner: 1h/24h counts, 24h success
rate, last success, and status (unknown <5 events/24h, operational ≥90%,
degraded 50–90%, down <50%).

Publishing follow-up (not in the ingest PR): a scheduled job polls
`sync_status_v1()` and updates Better Stack status-page partner
components / heartbeats on [status.libremiles.com](https://status.libremiles.com),
alerting private Slack `#ops` on degradation with hysteresis. This needs
a Better Stack API token in the job's secret store — never in the app or
repo. Until then the aggregate is queryable via the RPC only.
