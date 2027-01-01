# Environment setup

**Implemented.** Each mobile build reads one gitignored env file. Copy [the template](../apps/mobile/.env.example) and fill in the URL and publishable (or legacy anon) key from the **same** Supabase project. Keep existing files if they are already set up.

```mermaid
flowchart LR
    Template["apps/mobile/.env.example"] --> Local[".env.local"]
    Template --> IPhone[".env.iphone"]
    Template --> AndroidPhone[".env.android"]
    AndroidPhone --> AndroidUSB["USB Android install"]
    Local --> Sim["iOS Simulator and web"]
    Local --> Android["Android emulator"]
    IPhone --> USB["USB iPhone install"]
    Docker["Local Supabase"] --> Local
    Hosted["Hosted or staging HTTPS"] --> IPhone
    classDef private stroke-width:1.5px
    classDef public stroke-width:1.5px
    class Local,IPhone,Docker,Hosted private
```

| Use | File the build reads | Backend and sign-in | Command |
| --- | --- | --- | --- |
| iOS Simulator or local web | `apps/mobile/.env.local` | Local Docker API at `http://127.0.0.1:54321`. Set `EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH=true` and use **Continue with Local Dev Auth**. | `make mobile-ios` or `make mobile-web` |
| Android Emulator | `apps/mobile/.env.local` | Same Docker API as iOS/web. `make mobile-android` maps host `127.0.0.1` / `localhost` to `10.0.2.2` for this Metro session only and leaves the file unchanged. | `make mobile-android` |
| Native Android emulator | `apps/mobile/.env.local` | Same Docker API. Host `127.0.0.1` / `localhost` is mapped to `10.0.2.2` for this run only. | `make mobile-android-native` |
| Physical Android over USB | `apps/mobile/.env.android` | Hosted HTTPS Supabase; local dev auth off. | `make mobile-android-install` |
| Physical iPhone over USB | `apps/mobile/.env.iphone` | Hosted HTTPS Supabase with Google enabled. Keep Local Dev Auth off and use **Continue with Google**. | `make mobile-ios-install` |
| Hosted Feed pilot on a physical iPhone | `apps/mobile/.env.iphone` configured for **separate staging** | Staging URL and key. Apply the Feed migration to staging before testing the Feed. | `make mobile-ios-install` |

## Local Docker

From the repo root, start Docker and run `make sb-up` and `make sb-status`. If you do not already have a simulator config:

```sh
cp -n apps/mobile/.env.example apps/mobile/.env.local
```

Set the API URL and local public key from the status output. The Docker stack reads [`supabase/config.jsonc`](../supabase/config.jsonc), not the mobile env files. Restart Metro after changing `.env.local`.

## Physical iPhone

If you do not already have an iPhone config:

```sh
cp -n apps/mobile/.env.example apps/mobile/.env.iphone
```

Use the hosted project's HTTPS API URL and public key. The USB installer reads the `EXPO_PUBLIC_*` values from `.env.iphone` automatically, without falling back to `.env.local` or shell overrides. Run `make mobile-ios-install` again after changing the file; the settings are bundled into the app.

Use staging for Feed testing. The app reads published stories when the configured backend has the Feed migration; editor access is controlled by the server allowlist. Debug diagnostics are optional for personal test builds; turn them off for distribution.

Optional `EXPO_PUBLIC_SENTRY_DSN` enables the mobile error reporter. Builds without a DSN send nothing. See [Operations](operations.md).

## Physical Android

Copy the template once with `cp -n apps/mobile/.env.example apps/mobile/.env.android`. Fill in the hosted HTTPS Supabase URL and publishable (or legacy anon) key for the same project. Use a staging project for QA and keep local dev auth off. The installer reads all public settings from this file alone; changing it requires a rebuild. It builds in a temporary directory using locked dependencies, includes the JS bundle, and installs with the Expo template's debug signing. Allow disk space for one native build; the temporary project is removed afterwards. No Play Store or release credentials are needed.

## What stays private

Commit only `apps/mobile/.env.example`. The working `.env.local`, `.env.iphone`, and `.env.android` files are gitignored. Every `EXPO_PUBLIC_*` value is client-readable: never put server credentials, service-role keys, or Google OAuth client secrets in them. Configure Google credentials in the hosted Supabase dashboard. CI deployment settings are separate; see [Operations](operations.md).

See [Local testing](local-testing.md) for Docker commands, migrations, and device troubleshooting.
