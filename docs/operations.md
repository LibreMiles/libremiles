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

## Observability — locked, not yet implemented (21 Dec 2026)

One place for errors, uptime, heartbeats, alerts and status:
**Better Stack free** (EU region), fed by the Sentry SDK (scrubbed, no
replay/tracing/analytics) from mobile, extension and Edge Functions.
Supabase native logs remain the backend investigation tool. Supabase Log
Drains were rejected ($60/drain/month, Pro-only). Tracked in issue #34;
full decision on the
[wiki](https://github.com/LibreMiles/libremiles/wiki/Observability).
No account created and no code written yet.

## Funding

Donations only — no ads, no paywall — with lifetime supporter badges and an
opt-in leaderboard. Detail on the
[wiki](https://github.com/LibreMiles/libremiles/wiki/Funding).
