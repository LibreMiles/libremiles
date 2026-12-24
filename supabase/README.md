# Supabase

Migrations (`migrations/`), Edge Functions (`functions/`) and local config
(`config.jsonc`) for the LibreMiles backend. Commit this directory; never
commit local CLI state (`.temp/`) or secrets (`functions/.env`).

- Run it locally: [docs/local-testing.md](../docs/local-testing.md).
- How production changes ship (release-triggered only, GitHub integration
  intentionally disabled): [docs/operations.md](../docs/operations.md).
- A fresh project applies the Wallet baseline, then the Feed baseline. On
  `feat/partner-sync-status`, a local Supabase CLI start creates Cron and
  schedules both partner sync jobs. Hosted projects still enable Cron first.
  See [local migration history](../docs/local-testing.md#database-migrations)
  and [partner sync status](../docs/partner-sync-status.md).
- After a baseline has been applied in a shared environment, evolve it through
  new migrations. Make production schema changes through the release workflow.
