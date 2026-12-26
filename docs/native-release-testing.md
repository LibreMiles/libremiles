# Native smoke and release evidence

The [Android native smoke workflow](https://github.com/LibreMiles/libremiles/actions/workflows/android-smoke.yml) runs nightly on the default branch (00:47 IST) and on demand from the Actions tab. It is not a pull-request or merge-queue check. After a same-repository `release/vX.Y.Z` PR merges, the Release workflow calls it with the **exact merge commit**. All three scenarios must pass on that commit before the workflow can tag it and create a draft. A smoke failure leaves the merged bump in place without creating a tag or draft. Investigate the failure, then rerun the failed Release workflow on that same commit; a nightly pass on a different commit does not count.

The three independent jobs (guest light, guest dark, and signed-in Wallet) each start a disposable Supabase stack and build a throwaway APK (`org.libremiles.smoke`) before booting an emulator. The test verifies that the APK matches that fixture and emulator ABI. No deploy, hosted key, or APK upload is involved.

## What the Android emulator checks

- Guest Wallet is read-only and has example expiries. The guest flow runs in both in-app appearances and records screenshots.
- The synthetic local-dev user signs in from an empty Wallet. The Android flow adds a named Qatar manual account, checks its month-only expiry after a cold relaunch, edits to an exact date, and removes it with confirmation. It then adds a custom manual account with an exact-day expiry.
- The harness waits for the balance and date through the real local Auth/PostgREST API. It then clears app data, signs in again, and checks that the restored account appears in Wallet and its expiry appears in Expiries.

These checks do not cover Google OAuth, physical-device behavior, release signing, accessibility services, or live partner login. The current partner browser pilots are iOS-only. Android smoke does not claim fixture-based airline sync; use the parser and Wallet regression tests for that contract until a native iOS fixture path is available. Screenshots are comparison evidence, not automated pixel matching. Each job keeps separate evidence for each attempt, including JUnit results, Maestro debug logs, filtered launch logcat, crash logcat, and Linux process and memory snapshots. CI retries once only if the build completed but emulator launch/boot never reached the test, or ADB/Maestro explicitly lost the device. It cleans up the first stack before any retry. The retry starts from a fresh emulator and a freshly built APK matched to a new empty fixture, even in the signed-in Wallet scenario. Assertion failures, build failures, and unclassified failures are not retried. The local harness can separately retry a read-only guest flow after its disposable emulator reconnects. At startup, Maestro taps Android’s **Close app** button only when the system reports that `Pixel Launcher` or `com.google.android.googlesdksetup` isn’t responding. Other dialogs, including LibreMiles ANRs, are left in place; the normal app assertions still run.

## Run on a disposable local Android emulator

Install Node 24, JDK 17, Android build tools/platform tools, a Docker-compatible runtime, and [Maestro CLI 2.14.0](https://github.com/mobile-dev-inc/Maestro/releases/tag/cli-2.14.0). Boot a **fresh emulator**, not an active emulator or real phone. Find its serial using `adb devices`, then run from the repo root:

```sh
export NATIVE_SMOKE_SERIAL=emulator-5554  # replace with the disposable serial
export NATIVE_SMOKE_OUTPUT="$(mktemp -d)/results"
# Optional: NATIVE_SMOKE_SCENARIO=guest-light, guest-dark, wallet, partner-synthetic, or partner-matrix (default: all).
bash supabase/tests/with-local-stack.sh bash apps/mobile/e2e/android-smoke.sh
```
The optional `partner-synthetic` scenario checks Emirates connect, retained refresh, unlink, and fresh reconnect. The optional `partner-matrix` scenario runs the real Android UI and existing observers against network-blocked synthetic pages for each of the nine adapters. It checks the explicit sign-in handoff, saved balance and tier, refresh, and confirmed unlink. For IndiGo and Qatar it also checks that a permitted synthetic child frame loads but its URL cannot replace the main page. These cases require the dedicated smoke APK and disposable Supabase. Run the partner scenarios separately from the manual-first release gate; they do not contact live partners, establish access permission, or verify a real member’s login.


The command copies the app without dotenv files, prebuilds a release-mode APK signed for testing, and restricts local cleartext access to the emulator's host alias. It switches the smoke app appearance and clears the smoke app's data as part of the tests. It does not target the normal installed app. Do not distribute this APK or use the synthetic local login on hosted environments.

## Release evidence template

Use the **actual release candidate** against a **separate staging project** with synthetic accounts and Google test sign-in enabled as needed. Do not use production as staging. Fill in one row per platform and flow. Mark unrun items `NOT RUN` or `BLOCKED` with the reason, not `PASS`.

- Commit/tag:
- Artifact/version and checksum:
- Staging project label (no tokens or keys):
- Date/tester:
- Previous build/version for upgrade test:

| Platform and device/OS | Test | Result | Evidence or blocker |
| --- | --- | --- | --- |
| iPhone | Install release-mode app, Google sign-in, Wallet restore after relaunch | NOT RUN | |
| iPhone | Large text and VoiceOver through Wallet, Expiries, and changed screens | NOT RUN | |
| Android phone | Confirm expected signing certificate, install APK, upgrade from same-signing build without losing Wallet data | NOT RUN | |
| Android phone | Large text and TalkBack through Wallet, Expiries, and changed screens | NOT RUN | |
| Physical iPhone and each other platform offering Google sign-in | Same-account Google verification before deletion (checklist below) | NOT RUN | Use synthetic accounts on separate staging |
| Each platform being shipped | Guest and signed-in entry, changed Wallet/Feed flows, offline/reconnect | NOT RUN | |
| Disposable local and separate staging | Migration and API suite for any backend change | NOT RUN | |

Label simulator/emulator, browser, disposable local Supabase, and hosted staging evidence separately. Build and test before public release: publishing a stable GitHub release can trigger the production database workflow.

## Verify Google sign-in before account deletion

Use a disposable staging Google test user, not a personal or production account. Local password auth, a mocked OAuth callback and a browser test do **not** verify this provider interaction.

1. Sign in, add a synthetic Wallet entry, and wait more than five minutes. Open **Profile → Danger Zone**, review the disclosure and tap **Permanently delete my account**. Verify the app requests a new sign-in and the account still exists.
2. Cancel, then choose a different staging Google user on a second attempt. Neither action may switch the active Wallet, grant deletion, or delete either user.
3. Choose the original Google user. Verify the app returns to a separate final confirmation; cancelling here must leave the account intact. Repeat and explicitly confirm to delete only this test account.
4. Record the actual browser prompt (account chooser, password or another challenge), device, OS and app build. Do not record passwords, tokens, or account identifiers. Record failures as blockers before release on that platform.

The safeguard is a new same-user Supabase session and a recent primary sign-in, not proof of password re-entry or MFA. Google’s [account selection prompt](https://developers.google.com/identity/openid-connect/openid-connect#authenticationuriparameters) requests a choice of account; Google decides whether further authentication is necessary.
