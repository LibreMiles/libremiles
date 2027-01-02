---
title: Android APK beta
description: Build and verify a GitHub beta candidate without publishing it.
---

# Android APK beta

**Pre-release.** This is the maintainer runbook, not a download announcement. The beta is a free, universal APK on GitHub, not a Play Store or iOS release. The [release brief](https://github.com/LibreMiles/libremiles/wiki/Release-v0.2.0) defines scope; [#89](https://github.com/LibreMiles/libremiles/issues/89) tracks the gates still open.

## 1. Start with a smoke-tested draft

Use the [manual release workflow](operations.md#manual-releases-changed-25-dec-2026) from main. For v0.2.0 the bump from 0.1.x is **minor**. In the successful Release run, check both Android jobs (guest and Wallet), the **tested commit** in their job summaries, and the tag-and-draft step. Record the run URL and full tested merge SHA. A PR check, the outer run's head SHA, a tag by itself, or a draft by itself is not that evidence.

Fetch main and tags and make a fresh detached worktree at that tag. Compare its HEAD and the peeled tag to the recorded SHA; neither a newer main checkout nor an Android smoke/debug APK is the release candidate. The GitHub release must still be a **draft**.

## 2. Prepare two separate candidates

Use a trusted build machine with Node 24+, npm, JDK 17, Android SDK/NDK, SDK build-tools with `aapt` and `apksigner`, Git, tar, unzip, and enough space for a universal native build. Run from the clean tagged worktree.

The owner creates the **permanent** Android signing key outside the checkout, keeps two secure backups and verifies they can be read. Keep its passwords in your password manager. Record the public signing certificate SHA-256 independently (for example with `keytool -list -v -keystore /secure/path/to/release.keystore -alias libremiles`, which prompts). Never use the Android debug key. Do not paste a keystore, password, OTP, account identifier, or private test evidence into an issue. No signing materials need to be added to GitHub.

Prepare **two external public configuration files**, one for the isolated staging project and one for the intended production project. Each contains only its hosted `EXPO_PUBLIC_SUPABASE_URL`, corresponding `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and optionally its public Better Stack `EXPO_PUBLIC_SENTRY_DSN`. Never use an API token/private key. No local auth, debug, fixture overrides or Metro. Obtain the expected project references separately from the release owner; compare them and halt if identical.

```sh
# Required for both invocations. Use absolute paths; never put a password in a command.
export RELEASE_TAG=v0.2.0
export RELEASE_COMMIT='<full tested merge SHA from release-smoke>'
export ANDROID_STAGING_PROJECT_REF='<expected 20-character staging project ref>'
export ANDROID_PRODUCTION_PROJECT_REF='<different, expected production project ref>'
export ANDROID_HOME='/absolute/path/to/Android/sdk'
export ANDROID_BUILD_TOOLS="$ANDROID_HOME/build-tools/36.0.0"
export JAVA_HOME='/absolute/path/to/jdk-17'
export ANDROID_RELEASE_KEYSTORE='/secure/path/to/release.keystore'
export ANDROID_KEY_ALIAS='libremiles'
export ANDROID_RELEASE_CERT_SHA256='<independently recorded public certificate SHA-256>'
export APK_OUTPUT_DIR='/absolute/path/outside/the/repo'
mkdir -p "$APK_OUTPUT_DIR"

# Run separately. apksigner prompts for the key password(s); no secret goes to npm or Gradle.
RELEASE_PROFILE=staging \
  RELEASE_ENV_FILE='/secure/path/staging-public.env' make android-beta-apk
RELEASE_PROFILE=production \
  RELEASE_ENV_FILE='/secure/path/production-public.env' make android-beta-apk
```

The command exports only the tagged mobile source to a temporary directory. It uses locked dependencies, generates native code, and builds an **unsigned** release with an embedded bundle. Android's `apksigner` signs the APK outside Gradle. The command fails on a wrong package/version/code, debuggable APK, missing universal ABIs, missing bundle, failed signature, debug certificate or fingerprint mismatch. It never installs, uploads, deploys or publishes. It refuses to overwrite an existing candidate.

Each output directory contains the verified APK, a basename-only `.apk.sha256` and a local `evidence.json` with source, environment and artifact facts. Staging has a distinct `-staging` name but the **same** package, version code and signer as production. Never distribute or attach staging. Keep evidence beside the release record, redacting private operational details. Compare fingerprints, version code, package, tested SHA, environment hosts and minimum SDK before moving on.

## 3. Validate the draft assets

As owner, recheck the draft/tag/SHA, then attach **only** the production `libremiles-v0.2.0.apk` and `libremiles-v0.2.0.apk.sha256` to the draft. Do not use overwrite/clobber. Download both assets again *from that draft* into a new empty directory, not the build directory:

```sh
shasum -a 256 -c libremiles-v0.2.0.apk.sha256     # macOS; on Linux use sha256sum -c
"$ANDROID_BUILD_TOOLS/apksigner" verify --verbose --print-certs libremiles-v0.2.0.apk
```

Compare the downloaded APK digest to the **independently recorded production** `sha256` from step 2, not just the downloaded sidecar. Compare signer to the owner's independent certificate fingerprint. On mismatch, stop: do not install or publish it.

## 4. Complete the release gates in order

Use the [beta QA and release record](android-beta-checklist.md). Signed physical staging QA comes first. Only after that and owner approval should an operator deploy the **exact tag** to production. Then privately install the **unchanged** production draft APK and test it. A staging pass is not production evidence. Keep the environments on separate dedicated phones/profiles; do not treat updating staging in place as a clean production install.

Publish **as a prerelease** only after private production validation. Stable publishing can trigger a second backend deployment; do not promote casually. Before any announcement, download from the exact public tag while signed out, independently verify checksum and signer, and install on a physical device. No silent replacement; a corrected public binary needs a new version code and tag.

## Installing a published beta

Once a release is announced, use the exact release tag linked by the project, **not** GitHub Latest. Download the APK and matching checksum, verify as above and compare the signer and hash to the public release notes. Check the minimum Android version and tested-device limitations in those notes. Open the verified APK on your phone, allow installation from that browser or file manager if Android prompts, and turn that permission off afterward. An update should install in place over an earlier beta signed by the same key; never uninstall a Wallet just to bypass a signature mismatch.

[Help on Discord](https://discord.gg/juvyAdwPMd) · [Bug reports](https://github.com/LibreMiles/libremiles/issues/new?template=bug.yml) · [Privacy and account deletion](privacy.md#permanently-deleting-your-libremiles-account) · [Private security reports](../SECURITY.md)
