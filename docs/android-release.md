---
title: Android APK releases
description: Planned Android APK release automation and release signing setup.
---

# Android APK releases

LibreMiles plans to distribute Android builds as an APK attached to a
published GitHub Release. **There is no automatic APK build and attachment
workflow today.** Publishing a stable release can deploy Supabase; it does
not attach an APK. The [Android smoke build](native-release-testing.md) is
test-only and must not be distributed.

## Planned automation

The planned Android APK workflow would:

1. Checks out the release tag and verifies it is on `main`.
2. Stamps `expo.version` and `android.versionCode` from the tag
   (`apps/mobile/scripts/prepare-android-release.cjs`; versionCode is
   `major*10000000 + minor*100000 + patch`, monotonic across
   releases).
3. Runs `expo prebuild --platform android` (the generated `android/` folder
   is gitignored, like `ios/`).
4. Configures signing (below), then `./gradlew assembleRelease`.
5. Attaches `libremiles-vX.Y.Z.apk` plus a `.sha256` checksum to the release.

The planned workflow would skip prereleases and support building from
an existing tag without republishing.

Public build configuration would come from the GitHub `production` environment:
variables `EXPO_PUBLIC_SUPABASE_URL` and
`EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and the optional secret
`EXPO_PUBLIC_SENTRY_DSN`. These are client-readable values, never server
credentials (see [ENV.md](../ENV.md)).

## Release signing (do this before the first public APK)

Without signing secrets the planned workflow would build an APK that is
**debug-signed** and named `libremiles-vX.Y.Z-debug-signed.apk`. Debug-signed
APKs install fine for testing, but users cannot upgrade in place to a
release-signed build later (Android requires the same signing key), so set
up the real key before sharing the APK publicly.

Generate a keystore once, on your own machine, and back it up somewhere
safe (losing it means users must uninstall/reinstall to upgrade):

```sh
keytool -genkeypair -v \
  -keystore libremiles-release.keystore \
  -alias libremiles \
  -keyalg RSA -keysize 2048 -validity 10000
```

Then add these secrets to the GitHub `production` environment
(**Settings → Environments → production → Add secret**). Never commit the
keystore or passwords to the repo:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | `base64 -w0 libremiles-release.keystore` (macOS: `base64 -i libremiles-release.keystore`) |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password chosen above |
| `ANDROID_KEY_ALIAS` | `libremiles` |
| `ANDROID_KEY_PASSWORD` | Key password chosen above |

The planned workflow should fail if only some of the four secrets are set,
rather than silently falling back to debug signing.

## Installing

When a signed APK is attached to a release, download it and open it on the phone (allow
"install unknown apps" for the browser/files app when prompted). Verify the
download with the attached `.sha256` file if desired.
