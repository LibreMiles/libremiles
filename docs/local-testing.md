# Local testing

Run LibreMiles against a Supabase stack on your machine, then launch the Expo app and its checks. Commands below are run from the repository root. `make help` lists them.

## Prerequisites

- **Docker Desktop**, or another Docker runtime the Supabase CLI can use. The local stack is a set of containers.
- **Node.js 24** and npm. The [mobile workflow](../.github/workflows/mobile.yml) uses Node.js 24. `npx` runs the Supabase CLI; a global install is optional.
- **Xcode** with an iOS Simulator runtime for `make mobile-ios`. A USB device install also needs CocoaPods, Developer Mode, and an Apple Development signing identity.
- **Android Studio** with a configured emulator for `make mobile-android`.

## Quick start

1. Start Docker.
2. Run `make sb-up` and then `make sb-status`.
3. If you don’t already have one, copy `apps/mobile/.env.local.example` to `apps/mobile/.env.local` and fill the local publishable key.
4. Run `make mobile-install` once.
5. Start the app with `make mobile-ios`, `make mobile-android`, or `make mobile-web`.
6. Run `make mobile-typecheck` and `make mobile-test-unit`.

## Local Supabase

The CLI is `npx supabase` (`SUPABASE` in the Makefile). Local commands talk to Docker. They do not link a hosted project.

Local configuration is checked in at [`supabase/config.jsonc`](../supabase/config.jsonc) with `project_id: "milesapp"`, default API port `54321`, and `analytics.enabled` set to `false` so local startup does not depend on the optional `vector` log collector service.

### Commands

| Target | What it does |
| --- | --- |
| `make sb-start` | Start the local Supabase stack. |
| `make sb-up` | Start containers only when `supabase status` is not already healthy. If start fails, check that Docker Desktop is running. |
| `make sb-stop` | Stop the local Supabase stack. |
| `make sb-restart` | Stop, then start. This does not wipe data or reapply migrations. |
| `make sb-status` | Show local URLs and keys. Use the API URL and the publishable key. |
| `make sb-reset` | Recreate the local database, reapply `supabase/migrations/`, then load seed files enabled in the local config. |
| `make sb-push` | Apply pending local migrations without wiping the local database. |
| `make sb-migration-new NAME=describe_change` | Create a new file in `supabase/migrations/`. `NAME` is requiredeibccbnkkbleveigkfvcjjrtjlvhvihbedcdieihkfdf
. |
| `make sb-diff NAME=describe_change` | Write a migration from a schema diff. `NAME` is required. Set `DB_URL=postgresql://...` to diff that database; otherwise the command uses the local database. |
| `make sb-login` | Log the Supabase CLI into a hosted account. Local Docker does not require this. |

Override the CLI with `make sb-status SUPABASE="npx supabase"`.

## Environment setup

For a new simulator setup, copy the [Docker template](../apps/mobile/.env.local.example) and edit the copy. Do not overwrite an existing `.env.local`:

```sh
cp -n apps/mobile/.env.local.example apps/mobile/.env.local
```

The Docker template lists the public variables. Set them from `make sb-status`:

- `EXPO_PUBLIC_SUPABASE_URL` is the local API URL, with the host chosen for the client you are running.
- `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is the publishable key from the same status output. Older CLI versions label this key `anon key`.

| Where the app runs | Host and port |
| --- | --- |
| iOS Simulator and web (`make mobile-web`) | `127.0.0.1:54321` |
| Android Emulator | `10.0.2.2:54321` |
| A physical phone on the same network | the computer's LAN IP, port `54321` |

`10.0.2.2` is the Android Emulator alias for the host loopback address. On a physical phone, `127.0.0.1` is the phone itself, so use the computer's LAN address instead. Keep port `54321` unless `make sb-status` shows a different API port.

`apps/mobile/.env.local` and `apps/mobile/.env.iphone` are gitignored. Only the example files belong in Git. Do not put a secret key, a `service_role` JWT, an `sb_secret_…` value, or a Google OAuth client secret in that file. The mobile client rejects those values. `make sb-*` does not read `.env.local`.

The mobile client allows `http://` only for local dev hosts (`127.0.0.1`, `localhost`, `10.0.2.2`, and private LAN IPv4 addresses). Remote hosts still require `https://`.

### Local dev sign-in shortcut

To test signed-in flows against local Docker Supabase without Google OAuth credentials, enable the local dev sign-in shortcut in `apps/mobile/.env.local` (add `EXPO_PUBLIC_DEBUG_MODE=true` to show the Debug diagnostics panel):

```env
EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key-from-make-sb-status>
EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH=true
```

When `EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH=true` **and** `EXPO_PUBLIC_SUPABASE_URL` points to a local host, the welcome screen shows **Continue with Local Dev Auth**. It signs into a persistent local dev account (`dev@libremiles.local`, auto-created on first sign-in) so signing out and back in keeps the same user ID and restores your cloud-synced wallet.

> **Safety:** Leave `EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH` unset or `false` in production and release builds. The app also refuses to enable it for any non-local Supabase URL. Restart Metro (`make mobile-ios` / `make mobile-android`) after changing `apps/mobile/.env.local`.

### USB iPhone with hosted Supabase

Copy the [iPhone template](../apps/mobile/.env.iphone.example) to `apps/mobile/.env.iphone` and replace both placeholders with the hosted project URL and its public publishable key. Keep Local Dev Auth off. For a production project, keep both Feed flags off; use separate staging for unreleased Feed tests.

From the repository root:

```sh
cp -n apps/mobile/.env.iphone.example apps/mobile/.env.iphone
# Edit apps/mobile/.env.iphone, then:
make mobile-ios-install
```

The USB installer reads `.env.iphone` automatically. It fails before building if that file or its hosted public settings are missing, and never falls back to `.env.local` or exported Supabase values. The simulator continues to use `.env.local`. On the installed iPhone app, use **Continue with Google**.

## Database migrations

Checked-in SQL lives in `supabase/migrations/`. [`supabase/migrations/20261219120000_wallet_owner_private.sql`](../supabase/migrations/20261219120000_wallet_owner_private.sql) creates the owner-private wallet: `wallet_profile`, `wallet_accounts`, `wallet_expiries`, and `wallet_account_balance_history`, plus owner row level security. Profile theme defaults to the system appearance. Hide-balance is not stored. Account rows keep `last_partner_sync_at` for the latest successful partner observation. Every applied partner sync appends a history row, including resyncs whose balance is unchanged, and each row keeps the partner observation timestamp. Clients can read their own rows. Direct writes are revoked. Changes go through security-definer RPCs owned by `libremiles_wallet_rpc`.

There is no seed SQL in the repository yet. `make sb-reset` still runs any seed paths configured in `supabase/config.jsonc`.

Workflow:

1. Start the stack with `make sb-up`.
2. Apply what is already committed with `make sb-reset` (empty local database, then all migrations) or `make sb-push` (pending migrations only).
3. Add a migration with `make sb-migration-new NAME=describe_change`, edit the new SQL file, then `make sb-push` or `make sb-reset`.
4. To capture a schema change made in the local database, run `make sb-diff NAME=describe_change`.

`NAME` is a short snake_case description, for example `make sb-migration-new NAME=add_profile_indexes`.

## Running the mobile app

Install locked dependencies once:

```sh
make mobile-install
```

Metro listens on `127.0.0.1:8091` unless you set `MOBILE_PORT`.

| Command | What it does |
| --- | --- |
| `make mobile-ios` | Build and open the LibreMiles native dev app on the iOS Simulator. Requires Xcode. Frees port `8091` first when the listener is Expo or Metro. |
| `make mobile-android` | Open LibreMiles in Expo Go on the Android Emulator. |
| `make mobile-web` | Open the Expo web preview in the browser. |
| `make mobile-ios-install` | Build the current checkout, install it on a USB-connected iPhone, and open it. The installed app includes its JS bundle and can run without Metro. |

For a device install, unlock the phone and trust the computer. Set `IOS_DEVICE` to the phone's name or UDID when more than one device is connected. Set `IOS_TEAM` to the Xcode team ID when signing needs it. Native device artifacts are cached under `apps/mobile/.expo/ios-device/`.

Details of the product flow are in [mobile.md](mobile.md).

## Checks and tests

These do not need a running Supabase stack or an `.env.local` file.

| Command | What it does |
| --- | --- |
| `make mobile-typecheck` | Typecheck `apps/mobile` with `tsc --noEmit`. |
| `make mobile-test-unit` | Compile and run the wallet unit tests in `apps/mobile`. |

## Troubleshooting

**Docker is not running.** `make sb-start` and `make sb-up` need a running Docker daemon. Start Docker Desktop, wait until it is ready, then run `make sb-up` again. When start fails, `sb-up` prints: `Warning: Could not start local Supabase. Ensure Docker Desktop is running.`

**Port conflicts.** The local stack uses a block of ports, including API `54321`, database `54322`, Studio `54323`, and the shadow database `54320` used by `make sb-diff`. If start reports a port already allocated, another Supabase project or Postgres is using it. Stop that stack (`make sb-stop` in that project, or `npx supabase stop`) and retry. Metro uses `8091`. `make mobile-ios` runs `mobile-port-free` first and stops an existing Expo or Metro process on that port. If some other process holds `8091`, it exits and leaves that process running. Set `MOBILE_PORT` to choose another Metro port. The static website uses `8000` (`make website`, override with `WEBSITE_PORT`).

**Stale iPhone install lock.** `make mobile-ios-install` uses `apps/mobile/.expo/ios-device/install.lock`. If an install, `xcodebuild`, or `devicectl` process is still running, the target leaves the lock in place and exits. Wait for that install to finish. If those processes are gone and the lock remains, run `make mobile-ios-install` again. It removes the stale lock and continues. Do not delete the lock while an install is running.

**Analytics and the vector collector.** Local analytics is disabled in [`supabase/config.jsonc`](../supabase/config.jsonc) (`"analytics": { "enabled": false }`) so `make sb-start` does not depend on the optional `vector` log collector container. Turning analytics off does not change the API, Auth, or database. If you re-enable it and `vector` fails to become healthy, set `"enabled": false` again and restart with `make sb-restart`.

**`PGRST202` / missing `wallet_restore`.** Confirm `apps/mobile/.env.local` points to `http://127.0.0.1:54321` (not the hosted URL) and restart Metro so Expo picks up the new `EXPO_PUBLIC_*` values. If you are already on local, run `make sb-reset` to apply migrations and reload PostgREST's schema cache.

**Empty Users list or stale session after `make sb-reset`.** `make sb-reset` wipes `auth.users` and local tables. Reloading the app validates the cached session via `auth.getUser()` and automatically signs out deleted users (transient network/offline errors keep the cached session).

**Inspecting the local DB.** Open Studio at `http://127.0.0.1:54323`, or run one-off SQL with `npx supabase db query "<sql>"`.
