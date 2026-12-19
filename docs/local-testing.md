# Local testing

Run LibreMiles against a Supabase stack on your machine, then launch the Expo app and its checks. Commands below are run from the repository root. `make help` lists them.

## Prerequisites

- **Docker Desktop**, or another Docker runtime the Supabase CLI can use. The local stack is a set of containers.
- **Node.js 24** and npm. The [mobile workflow](../.github/workflows/mobile.yml) uses Node.js 24. `npx` runs the Supabase CLI; a global install is optional.
- **Xcode** with an iOS Simulator runtime for `make mobile-ios`. A USB device install also needs CocoaPods, Developer Mode, and an Apple Development signing identity.
- **Android Studio** with a configured emulator for `make mobile-android`.

## Quick start

1. Start Docker.
2. If the repo has no `supabase/config.toml` or `supabase/config.jsonc`, create the local config with `npx supabase init` (see below).
3. Run `make sb-up` and then `make sb-status`.
4. Copy `apps/mobile/.env.example` to `apps/mobile/.env.local` and fill the local API URL and publishable key.
5. Run `make mobile-install` once.
6. Start the app with `make mobile-ios`, `make mobile-android`, or `make mobile-web`.
7. Run `make mobile-typecheck` and `make mobile-test-unit`.

## Local Supabase

The CLI is `npx supabase` (`SUPABASE` in the Makefile). Local commands talk to Docker. They do not link a hosted project.

### Create the local config when it is missing

This repository ships migrations only. There is no `supabase/config.toml` or `supabase/config.jsonc` in the tree. From the repository root:

```sh
npx supabase init
```

`init` adds a local config file beside `supabase/migrations/` and leaves those SQL files in place. It does not log you in or link a hosted project. Do not pass `--force`; that replaces an existing config file.

Which file you get depends on the CLI that `npx` runs:

- CLI 3.4.0 and later (24 November 2026) writes `supabase/config.jsonc`.
- Earlier versions write `supabase/config.toml`.

The CLI reads either file. The same keys work in both. A `config.json` or `config.jsonc` file takes precedence over `config.toml`. Having both `config.json` and `config.jsonc` is an error. To turn a new JSONC config into TOML, run `npx supabase config convert --to toml` (CLI 3.3.0 or later). That writes `config.toml` and moves `config.jsonc` to a backup. Delete the backup after you check the result so it is not committed.

`make sb-start`, `make sb-status`, `make sb-push`, and `make sb-reset` need one of these config files. Ports come from it. The default API port is `54321`.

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
| `make sb-migration-new NAME=describe_change` | Create a new file in `supabase/migrations/`. `NAME` is required. |
| `make sb-diff NAME=describe_change` | Write a migration from a schema diff. `NAME` is required. Set `DB_URL=postgresql://...` to diff that database; otherwise the command uses the local database. |
| `make sb-login` | Log the Supabase CLI into a hosted account. Local Docker does not require this. |

Override the CLI with `make sb-status SUPABASE="npx supabase"`.

## Environment setup

Copy the example file and edit the copy:

```sh
cp apps/mobile/.env.example apps/mobile/.env.local
```

`apps/mobile/.env.example` lists the public variables. Set them from `make sb-status`:

- `EXPO_PUBLIC_SUPABASE_URL` is the local API URL, with the host chosen for the client you are running.
- `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is the publishable key from the same status output. Older CLI versions label this key `anon key`.

| Where the app runs | Host and port |
| --- | --- |
| iOS Simulator and web (`make mobile-web`) | `127.0.0.1:54321` |
| Android Emulator | `10.0.2.2:54321` |
| A physical phone on the same network | the computer's LAN IP, port `54321` |

`10.0.2.2` is the Android Emulator alias for the host loopback address. On a physical phone, `127.0.0.1` is the phone itself, so use the computer's LAN address instead. Keep port `54321` unless `make sb-status` shows a different API port.

`apps/mobile/.env.local` is gitignored (`.env.*`, with an exception for `.env.example`). Do not commit it. Do not put a secret key, a `service_role` JWT, an `sb_secret_…` value, or a Google OAuth client secret in that file. The mobile client rejects those values. `make sb-*` does not read `.env.local`.

The mobile client accepts only an `https://` URL for `EXPO_PUBLIC_SUPABASE_URL` (`apps/mobile/src/auth/config.ts` and `apps/mobile/scripts/public-env.cjs`). `make sb-status` prints an `http://` API URL unless local API TLS is enabled. Use the host and port above with a scheme the client accepts.

## Database migrations

Checked-in SQL lives in `supabase/migrations/`. The current migration is [`supabase/migrations/20261219120000_wallet_owner_private.sql`](../supabase/migrations/20261219120000_wallet_owner_private.sql). It creates the owner-private wallet: `wallet_settings`, `wallet_accounts`, `wallet_expiries`, and `wallet_balance_history`, plus owner row level security. Clients can read their own rows. Direct writes are revoked. Changes go through security-definer RPCs owned by `libremiles_wallet_rpc`.

There is no seed SQL in the repository yet. `make sb-reset` still runs whatever seed paths the local config enables after you run `npx supabase init`.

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

**Analytics and the vector collector.** Local analytics starts an optional `vector` log collector. That container can fail to become healthy when Docker does not expose the expected log socket, and then `make sb-start` fails. After `npx supabase init`, turn analytics off in the local config so the stack does not depend on vector.

In `supabase/config.toml`:

```toml
[analytics]
enabled = false
```

In `supabase/config.jsonc`, set the same key on the existing `analytics` object. Do not add a second `analytics` key:

```jsonc
"analytics": {
  "enabled": false
}
```

Then run `make sb-start` again. Turning analytics off does not change the API, Auth, or database. This repository does not commit a config file; keep that edit in the file you generated locally.
