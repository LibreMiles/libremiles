# Architecture

LibreMiles is a free, open-source, privacy-first rewards wallet for miles and
points balances and expiries, India-focused. This page is the repo-operational
summary; design detail lives on the
[wiki](https://github.com/LibreMiles/libremiles/wiki).

## Surfaces

- **Mobile app** — Expo / React Native / TypeScript in `apps/mobile/`
  (iOS and Android). The primary surface.
- **Chrome extension** — planned; syncs balances after the user logs in to
  each program themselves.
- **Website** — static marketing/privacy site at
  [libremiles.com](https://libremiles.com), deployed from `apps/website/`.
- **No public web app** and no desktop app. The HTML files under `design/`
  are reference prototypes with example data.

## Privacy model

- No Gmail/inbox parsing. No stored loyalty passwords, OTPs, cookies or
  session exports — ever, including in fixtures.
- The user logs in to each loyalty program themselves (in-app browser or
  extension). Balances are read on-device.
- Only extracted fields sync to the cloud: balance, tier, expiry. Nothing
  else about the user's accounts leaves the device.
- Social/community screenshots use demo or masked data only, never real
  membership IDs.

## Backend

Supabase (Free plan, Mumbai `ap-south-1`):

- **Postgres with Row Level Security** — each user can only read their own
  accounts and balances.
- **Auth** — Google/email sign-in; guest mode is a read-only sample portfolio.
- **Edge Functions** — sync ingest endpoint and other server-side work.
- **pg_cron / pgmq** — expiry scans and reminder jobs.
- **Storage** — signed parser configs and user exports.

Schema lives in `supabase/migrations/`; local config is
`supabase/config.jsonc`. See [local testing](local-testing.md) to run the
stack locally and [operations](operations.md) for how production changes ship.

## Data-flow rules

- **Schema and reference data** (programs, transfer partners, catalog):
  migrations in git. Never edit production schema in the Supabase dashboard;
  never edit an applied migration — always add a new one.
- **User data** (accounts, balances, expiries): app/extension → Supabase Auth
  session → PostgREST/RPC under RLS, or an Edge Function that validates and
  writes. Never direct database access from a client.
- **Secrets**: Supabase/GitHub secret stores only. Never in git, chat, or the
  client bundle. No service-role key in any client.
- **Files/exports**: Supabase Storage with signed URLs and RLS policies.
