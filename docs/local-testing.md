# Local testing

**Implemented.** Run LibreMiles against a Supabase stack on your machine, then launch the Expo app and its checks. Commands below are run from the repository root. `make help` lists them.

```mermaid
flowchart TD
    Docker["Start Docker"] --> Stack["make sb-up"]
    Stack --> Env["Write apps/mobile/.env.local"]
    Env --> Install["make mobile-install"]
    Install --> App{"Choose a target"}
    App --> IOS["make mobile-ios · native iOS Simulator"]
    App --> Android["make mobile-android · Native app"]
    App --> Web["make mobile-web"]
    Install --> Checks["make mobile-typecheck and make mobile-test-unit"]
    classDef private stroke-width:1.5px
    classDef public stroke-width:1.5px
    classDef ok stroke-width:1.5px
    class Stack private
    class IOS,Android,Web public
    class Checks ok
```

## Prerequisites

- **Docker Desktop**, or another Docker runtime the Supabase CLI can use. The local stack is a set of containers.
- **Node.js 24** and npm. The [mobile workflow](../.github/workflows/mobile.yml) uses Node.js 24. `npx` runs the Supabase CLI; a global install is optional.
- **Xcode** with an iOS 17 or newer Simulator runtime for `make mobile-ios`. A USB device install also needs CocoaPods, Developer Mode, and an Apple Development signing identity.
- **Android Studio** with an emulator for Android development. Native builds also need JDK 17, Android SDK platform/build tools, and platform-tools (ADB). Export `ANDROID_HOME` to the SDK root when it is not in the default location.

## Quick start

1. Start Docker.
2. Run `make sb-up` and then `make sb-status`.
3. Set up the local profile in [Environment setup](environment.md). Keep any existing `apps/mobile/.env.local`.
4. Run `make mobile-install` once.
5. Start the app with `make mobile-ios`, `make mobile-android`, or `make mobile-web`.
6. Run `make mobile-typecheck` and `make mobile-test-unit`.

## Local Supabase

The CLI is `npx supabase` (`SUPABASE` in the Makefile). Local commands talk to Docker. They do not link a hosted project.

Local configuration is checked in at [`supabase/config.jsonc`](../supabase/config.jsonc) with `project_id: "milesapp"`, default API port `54321`, and `analytics.enabled` set to `false` so local startup does not depend on the optional `vector` log collector service. The Supabase CLI does not read the mobile env files.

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

## Database migrations

Checked-in SQL lives in `supabase/migrations/`.

[`wallet_baseline`](../supabase/migrations/20261222203621_wallet_baseline.sql) creates the owner-private wallet: `wallet_profile`, `wallet_accounts`, `wallet_expiries`, and `wallet_account_balance_history`, plus owner row-level security. Profile theme defaults to the system appearance. Hide-balance is not stored. Account rows keep `last_partner_sync_at` for the latest successful partner observation. Every applied partner sync appends a history row, including resyncs whose balance is unchanged, and each row keeps the partner observation timestamp. Clients can read their own rows. Direct writes are revoked. Changes go through security-definer RPCs owned by `libremiles_wallet_rpc`.

For a fresh database, apply the Wallet baseline and then the [Feed baseline](../supabase/migrations/20261222215742_feed_baseline.sql). The Feed baseline includes private Reporter drafts, Editor approval and rejection, and published-story corrections. It creates the single review queue; it does not create a Source inbox. It deliberately aborts if a Feed schema is already present.

The [partner sync-status migration](../supabase/migrations/20261222220000_partner_sync_status.sql) includes the final privacy policy, monitoring, and deletion of account-linked votes. A fresh local Supabase CLI start creates `pg_cron` and schedules both partner sync jobs. Verify that bootstrap with `sh supabase/tests/run-partner-sync-status.sh`. That script allocates its own workdir, generates a unique project ID, and uses isolated ports. Hosted projects still need Cron enabled first. See [Partner sync status](partner-sync-status.md).

[Wallet membership verification](../supabase/migrations/20270101154500_wallet_membership_identity.sql) is separate so tests can verify that pre-existing synced rows are not enrolled automatically. Fresh accounts can link after the first verified sync.

**Do not run `make sb-push`, `make sb-reset`, or repair migration history on a data-bearing database as part of switching baselines.** Keep the existing instance intact. Use a fresh disposable database for testing, or back up and test a separate data-preserving upgrade on a copy before changing an existing instance. Verify Wallet and Feed migration history before any hosted rollout.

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

Metro uses separate default ports: Android `8091`, iOS `8092`, and web `8093`. Native and Expo Go share the port for their platform. Rerunning a target restarts Metro from this worktree on that port. Other worktrees and unrelated listeners are left alone. Set `MOBILE_PORT` to choose a different unused port.

| Command | What it does |
| --- | --- |
| `make mobile-simulators` | Build and open both native apps in parallel with their default ports. Leave `MOBILE_PORT` unset. |
| `make mobile-ios` | Build and open the native LibreMiles dev app on the iOS Simulator. Requires Xcode. |
| `make mobile-ios-go` | Open the app in Expo Go on iOS Simulator for quick UI checks without building LibreMiles. No native partner sign-in or sync. Requires Xcode and a compatible simulator runtime. |
| `make mobile-android` | Start or reuse an Android emulator, build and install the native debug app with partner sign-in and sync, then open it with Metro. Requires a valid `.env.local`. |
| `make mobile-android-go` | Reuse a running Android emulator or start the first configured virtual device. Wait up to three minutes for Android to boot, then start Metro and open Expo Go on that emulator serial. When `.env.local` is present, the URL and publishable key are read together; a loopback URL is mapped to `10.0.2.2` for this Metro session only. Missing `.env.local` or a down local Auth service prints a warning and still opens Expo Go for guest use. An invalid or rejected `.env.local` stops the launch and does not fall back to Expo dotenv or shell `EXPO_PUBLIC_*` values. Create a virtual device in Android Studio Device Manager if needed. |
| `make mobile-android-install` | Build and open a standalone debug-signed QA APK on one authorized USB phone using `.env.android`. No Metro, emulator, production signing, or publishing. |
| `make mobile-web` | Open the Expo web preview in the browser. |
| `make mobile-ios-install` | Build with `.env.iphone`, install it on a USB-connected iPhone, and open it. The installed app includes its JS bundle and can run without Metro. |

For Android, run `adb devices -l` (or `"$ANDROID_HOME/platform-tools/adb" devices -l`). If multiple emulators or phones are connected, set the exact serial, e.g. `make mobile-android ANDROID_SERIAL=emulator-5554` or `make mobile-android-install ANDROID_SERIAL=<phone-serial>`. The USB target requires USB debugging enabled and authorized; it will not target a wireless device or emulator. Neither native target uninstalls the app or forces a downgrade. If the installed app is newer or signed by another key, use a dedicated test device rather than uninstalling and losing its data.

For an iOS device install, unlock the phone and trust the computer. Set `IOS_DEVICE` to the phone's name or UDID when more than one device is connected. Set `IOS_TEAM` to the Xcode team ID when signing needs it. Native device artifacts are cached under `apps/mobile/.expo/ios-device/`.

Product flow is in [Mobile](mobile.md). Native simulator checks follow the [iOS simulator skill](../.agents/skills/libremiles-ios-simulator/SKILL.md).

## Checks and tests

These do not need a running Supabase stack or an `.env.local` file.

| Command | What it does |
| --- | --- |
| `make mobile-typecheck` | Typecheck `apps/mobile` with `tsc --noEmit`. |
| `make mobile-test-unit` | Run discovered TypeScript unit tests and `scripts/**/*.test.cjs` tests, including Android release versioning and signing configuration. |
| `make mobile-test-component` | Run React Native behavior tests for Feed review and Wallet sync failure/recovery. |
| `make mobile-lint` / `make mobile-format-check` | Run Biome lint and check formatting for mobile source and test tooling. |
| `make db-test` | Run the isolated Feed SQL fixture with modeled client roles. |
| `make docs-test` | Build the handbook and smoke-test key pages. |
| `python3 design/stitch_preview.py --check` | Compare local design exports to the saved hashes. See [Design references](design.md). |
| `npm --prefix design test` | Run gallery and demo browser checks after `npm --prefix design ci`. |
| `npm --prefix apps/safari-extension-prototype test` | Run the Safari prototype JS parser, manifest, and fixture checks. See [Safari extension prototype](safari-extension-prototype.md). |
| `npm --prefix apps/safari-extension-prototype run test:swift` | Run the Safari prototype native validator and store tests. |

`make db-test-integration` additionally requires Docker on PATH. It pins Supabase CLI 3.8.0, starts a temporary project on unused loopback API/DB ports, and destroys only that project on exit. It uses synthetic identities with real local Auth/PostgREST to check two-owner Wallet isolation, balance ordering, tombstones and account deletion, plus Feed draft revision and rejection, published corrections and rollback, and Reporter/Editor/reader permissions against the full history. It upgrades a synthetic Wallet-only database through the partner-sync release, then applies the forward Auth-deletion migration separately and verifies the existing Wallet data survives both steps. The same disposable stack then runs the membership-link SQL checks, including a server-scoped verifier, observation-bound enrollment, restore with no verifier, mismatch, deletion, legacy refusal, owner-change rejection, and concurrent enroll. This is not a claim that an existing hosted migration ledger has been tested.

On relevant pull requests and merge-queue revisions, the [required gate](required-gate.md) invokes Database CI. The `All required checks passed` result requires both the `Feed SQL fixture` and `Wallet and Feed on local Supabase` jobs to pass when database coverage is selected.

[Native smoke and release evidence](native-release-testing.md) describes emulator automation and which physical-device, staging, and accessibility checks must still be recorded separately.

Feed database and web checks are listed in [Feed publishing](feed-publish-backend.md). Partner sync-status checks start an isolated Supabase CLI project with `sh supabase/tests/run-partner-sync-status.sh` and do not use the existing local Supabase database. The runner allocates its own workdir and a unique project ID, then runs a concurrent ingest check against the shared 600/min cap. Monitor integration checks are in `node --test supabase/scripts/partner-sync-monitor.test.mjs`. Website preview is in [Website](website.md).

## Troubleshooting

**Docker is not running.** `make sb-start` and `make sb-up` need a running Docker daemon. Start Docker Desktop, wait until it is ready, then run `make sb-up` again. When start fails, `sb-up` prints: `Warning: Could not start local Supabase. Ensure Docker Desktop is running.`

**Port conflicts.** The local stack uses a block of ports, including API `54321`, database `54322`, Studio `54323`, and the shadow database `54320` used by `make sb-diff`. If start reports a port already allocated, another Supabase project or Postgres is using it. Stop that stack (`make sb-stop` in that project, or `npx supabase stop`) and retry. If a development port is held by a different worktree or a non-Metro process, the Make target stops without killing it. Use an unused `MOBILE_PORT` for that session. The static website uses `8000` (`make website`, override with `WEBSITE_PORT`). The handbook preview uses `3000` (`make docs-serve`, override with `DOCS_PORT`). The Safari prototype fixture uses `4173`.

**Stale iPhone install lock.** `make mobile-ios-install` uses `apps/mobile/.expo/ios-device/install.lock`. If an install, `xcodebuild`, or `devicectl` process is still running, the target leaves the lock in place and exits. Wait for that install to finish. If those processes are gone and the lock remains, run `make mobile-ios-install` again. It removes the stale lock and continues. Do not delete the lock while an install is running.

**Analytics and the vector collector.** Local analytics is disabled in [`supabase/config.jsonc`](../supabase/config.jsonc) (`"analytics": { "enabled": false }`) so `make sb-start` does not depend on the optional `vector` log collector container. Turning analytics off does not change the API, Auth, or database. If you re-enable it and `vector` fails to become healthy, set `"enabled": false` again and restart with `make sb-restart`.

**`PGRST202` / missing `wallet_restore`.** Confirm `apps/mobile/.env.local` points to `http://127.0.0.1:54321` (not the hosted URL) and restart Metro so Expo picks up the new `EXPO_PUBLIC_*` values. If you are already on local, run `make sb-reset` to apply migrations and reload PostgREST's schema cache.

**Android emulator cannot reach local Supabase.** Keep `apps/mobile/.env.local` on `http://127.0.0.1:54321` so iOS and web stay unchanged. `make mobile-android` maps the loopback URL to `http://10.0.2.2:54321` for the native Android build session without editing the file. The optional `make mobile-android-go` preview checks Auth health first and applies the same mapping. If `.env.local` is missing or local Auth is down, the launcher warns and still opens Expo Go so guest mode remains usable. If `.env.local` is present but invalid, the launcher stops. Local Dev Auth shows **Can't reach local Supabase. Start it on your Mac, then try again.** when the emulator cannot connect.

**Empty Users list or stale session after `make sb-reset`.** `make sb-reset` wipes `auth.users` and local tables. Reloading the app validates the cached session via `auth.getUser()` and automatically signs out deleted users. Transient network or offline errors keep the cached session.

**Inspecting the local DB.** Open Studio at `http://127.0.0.1:54323`, or run one-off SQL with `npx supabase db query "<sql>"`.
