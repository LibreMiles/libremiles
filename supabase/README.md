# Supabase

Migrations (`migrations/`), Edge Functions (`functions/`) and local config
(`config.jsonc`) for the LibreMiles backend. Commit this directory; never
commit local CLI state (`.temp/`) or secrets (`functions/.env`).

- Run it locally: [docs/local-testing.md](../docs/local-testing.md).
- How production changes ship (release-triggered only, GitHub integration
  intentionally disabled): [docs/operations.md](../docs/operations.md).
- Never edit production schema in the dashboard, and never edit an applied
  migration — always add a new one.
