# Environment setup

Use the single [mobile environment template](apps/mobile/.env.example). Copy it to the file for the build you're running, then fill in the URL and the publishable (or legacy anon) key from the **same** Supabase project. Keep your existing configs if they're already set up.

| Use | File the build reads | Backend and sign-in | Command |
| --- | --- | --- | --- |
| iOS Simulator or local web | `apps/mobile/.env.local` | Local Docker API at `http://127.0.0.1:54321`. Set `EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH=true` and use **Continue with Local Dev Auth**. | `make mobile-ios` or `make mobile-web` |
| Android Emulator | `apps/mobile/.env.local` | Same Docker API, using `http://10.0.2.2:54321` from the emulator. | `make mobile-android` |
| Physical iPhone over USB | `apps/mobile/.env.iphone` | Hosted HTTPS Supabase with Google enabled. Keep Local Dev Auth off and use **Continue with Google**. | `make mobile-ios-install` |
| Hosted Feed pilot on a physical iPhone | `apps/mobile/.env.iphone` configured for **separate staging** | Staging URL and key. Apply the Feed migration to staging before testing the Feed. | `make mobile-ios-install` |

## Local Docker

From the repo root, start Docker and run `make sb-up` and `make sb-status`. If you don't already have a simulator config:

```sh
cp -n apps/mobile/.env.example apps/mobile/.env.local
```

Set the API URL and local public key from the status output. The Docker stack reads [`supabase/config.jsonc`](supabase/config.jsonc), not the mobile env files. Restart Metro after changing `.env.local`.

## Physical iPhone

If you don't already have an iPhone config:

```sh
cp -n apps/mobile/.env.example apps/mobile/.env.iphone
```

Use the hosted project's HTTPS API URL and public key. The USB installer reads the `EXPO_PUBLIC_*` values from `.env.iphone` automatically, without falling back to `.env.local` or shell overrides. Run `make mobile-ios-install` again after changing the file; the settings are bundled into the app.

Use staging for Feed testing. The app reads published stories automatically when the configured backend has the Feed migration; editor access is controlled by the server allowlist. Debug diagnostics are optional for personal test builds; turn them off for distribution.

## What stays private

Commit only `apps/mobile/.env.example`. The working `.env.local` and `.env.iphone` files are gitignored. Every `EXPO_PUBLIC_*` value is client-readable: never put server credentials, service-role keys, or Google OAuth client secrets in them. Configure Google credentials in the hosted Supabase dashboard. CI deployment settings are separate; see [Operations](docs/operations.md).

See [Local testing](docs/local-testing.md) for Docker commands, migrations, and device troubleshooting.
