# Native smoke and release evidence

The [Native Maestro smoke workflow](https://github.com/LibreMiles/libremiles/actions/workflows/android-smoke.yml) runs nightly on the default branch (00:47 IST) and on demand from the Actions tab. It is not a pull-request or merge-queue check. After a same-repository `release/vX.Y.Z` PR merges, the Release workflow calls it with the **exact merge commit**. All Android scenarios must pass on that commit before the workflow can tag it and create a draft. A smoke failure leaves the merged bump in place without creating a tag or draft. Investigate the failure, then rerun the failed Release workflow on that same commit; a nightly pass on a different commit does not count.

The two independent jobs (guest and signed-in Wallet) each start a disposable Supabase stack and build a throwaway APK (`org.libremiles.smoke`) before booting an emulator. The test verifies that the APK matches that fixture and emulator ABI. No deploy, hosted key, or APK upload is involved.

Each emulator boot carries one flow. The signed-in Wallet job boots a separate emulator for the add flow and for the restore flow, and the REST wait between them runs with no emulator up. Both flows stay in one job because each job owns its disposable stack and the restore flow reads the account the add flow wrote. The AVD is an AOSP `default` image on a lighter profile, because the smoke flows never reach Google sign-in and the guest Play services and Play Store processes only compete with the test for the runner's four cores.

## What the Android emulator checks

- Guest Wallet is read-only and has example expiries. The guest flow runs in the light appearance and records screenshots; theme/visual coverage for both appearances belongs in cheaper screenshot/component tests, not a second emulator job.
- The synthetic local-dev user signs in from an empty Wallet, adds a named Qatar account with a month-only expiry, verifies it after a cold relaunch, edits it to an exact date, and removes it with confirmation. The add flow then saves a custom account with an exact-day expiry.
- The add lane polls the real local Auth/PostgREST API for the saved balance and exact date before uninstalling the app. In hosted CI, restore starts on a fresh emulator, reuses that exact stock APK, fixture and expiry, and checks both Wallet and Expiries. This separate add/restore sequence is reserved for the hosted harness.

These checks do not cover Google OAuth, physical-device behavior, release signing, accessibility services, or live partner login. The default Android job covers guest and manual Wallet flows. The separate local partner scenarios below use synthetic pages and do not exercise live sign-ins. Screenshots are comparison evidence, not automated pixel matching. Each scenario and attempt keeps separate evidence, including JUnit results, Maestro debug logs, filtered launch logcat, crash logcat, and Linux process and memory snapshots, and each attempt uploads its own artifact. The step summary repeats that attempt's failure classification and JUnit failure line, so a red job names its cause without an artifact download. CI retries once only if the build completed but emulator launch/boot never reached the test, or ADB/Maestro explicitly lost the device; every other failure, including a failed `tapOn`, `scrollUntilVisible`, `extendedWaitUntil` or `assertVisible`, is reported without a retry. A Wallet add retry cleans up the first stack and rebuilds against a new empty fixture. A Wallet restore retry reuses the running fixture, because the account it restores has to survive. The local harness can separately retry a read-only guest flow after its disposable emulator reconnects. Startup dismisses only an allowlisted Android system ANR dialog (`Pixel Launcher`, `Launcher3`, `Quickstep` or `com.google.android.googlesdksetup`); it leaves LibreMiles ANRs and the app's normal assertions untouched.

## Run on a disposable local Android emulator

Install Node 24, JDK 17, Android build tools/platform tools, a Docker-compatible runtime, and [Maestro CLI 2.14.0](https://github.com/mobile-dev-inc/Maestro/releases/tag/cli-2.14.0). Boot a **fresh emulator**, not an active emulator or real phone. Find its serial using `adb devices`, then run from the repo root:

```sh
export NATIVE_SMOKE_SERIAL=emulator-5554  # replace with the disposable serial
export NATIVE_SMOKE_OUTPUT="$(mktemp -d)/results"
# Optional: NATIVE_SMOKE_SCENARIO=guest-light, guest-dark, wallet, partner-synthetic, or partner-matrix (default: all).
bash supabase/tests/with-local-stack.sh bash apps/mobile/e2e/android-smoke.sh
```
Use `NATIVE_SMOKE_SCENARIO=wallet` locally to run add and restore against one disposable Supabase fixture. The same disposable emulator clears the smoke app’s data before restore; there is no standalone local restore against a new empty fixture.

## Local two-device Wallet sync (iOS ↔ Android)

Run **`make mobile-two-device-sync`** from the repo root on an Apple silicon Mac. This is a local regression test, not a hosted CI or release gate. It uses a synthetic British Airways membership, not live partner credentials or an actual Google login.

Prerequisites: Node 24, JDK 17, Xcode with an installed iPhone runtime (iOS 17+), CocoaPods, Android SDK command-line/build tools, the AOSP Android 15 ARM64 image (`system-images;android-35;default;arm64-v8a`), a running Docker-compatible engine, and Maestro CLI 2.14.0. Allow time and disk space for **two native Release-mode builds**. Run `python3 apps/mobile/e2e/two-device/run.py --preflight` to check installed tooling, or `--plan` to see the sequence without starting anything.

The command creates its own loopback Supabase project, iPhone simulator and headless Android AVD. It never picks an existing simulator, chooses emulator-5554, requires Metro, or resets a developer Wallet. It builds the smoke application once per platform with independent local partner storage, reuses the two builds across the sequence, and removes its own disposable resources on exit. Old builds cannot be reused across different fixture endpoints and keys. Both devices sign in as the same **LibreMiles** test user; each must establish its **own partner** session.

| Stage | Expected result |
| --- | --- |
| 1. iOS connects | One enrolled British Airways row with 14,500 Avios. |
| 2. Android restores and tries a different membership | Sees 14,500 read-only, needs its own sign-in, and is refused. No row, history or expiry change. |
| 3. Android signs in with the matching membership | Links to the original row, now 15,600; the original observation remains. |
| 4–5. iOS refreshes; Android reopens the Wallet | iOS writes 14,600; Android shows it on the same row. |
| 6–7. Android refreshes; iOS reopens the Wallet | Android writes 15,700; iOS shows it on the same row. |
| 8–9. Android disconnects locally; iOS opens details | **Sync now** on Android requires independent partner sign-in again. iOS can still refresh through its own session. Cloud row and history stay unchanged. |

Read **`[n/9]`** in the terminal for the active stage, elapsed time and remaining queue. The printed private results directory contains `run.json` (tested revision, dirty flag and build/device/test phase), `status.json` (stage queue), one small JUnit verdict per attempted stage and only allowlisted checkpoint data. A pass requires both the correct Maestro device report **and** the corresponding cloud assertion. The first failure stops the run and leaves subsequent stages queued. Raw native logs, token responses, view hierarchies and app binaries are not retained. To investigate locally, set `TWO_DEVICE_INSPECT_SECONDS=180` (maximum 300). A failed UI phase pauses without replaying any write. If only a read-only cloud assertion failed, the terminal shows how to retry that check once on the same private fixture. The report marks the retry. This does not test other partners, physical phones, live sign-in, background push or hosted sync.

**Implementation follow-up, not a sync failure:** the initial and full Wallet writers (`mapInitialAccountArgs` and `deterministicChildUuid` in `apps/mobile/src/data/partnerBalanceObservation.ts`) derive expiry child IDs differently. The British Airways expiry update (`apps/mobile/src/data/cloudWallet.ts`) can retire the initial expiry and leave one active expiry for the same date. The full-write SQL (`supabase/migrations/20261225100000_wallet_coming_soon_providers.sql`) also advances revision and update time on replayed history rows. A future optimization could preserve that child ID and skip no-op updates. The test still fails for duplicate active expiries, a wrong date or amount, rewritten historical observations, or any cloud change after a rejected link or local disconnect.

## Additional local Android scenarios

The optional `partner-synthetic` scenario checks Emirates connect, retained refresh, unlink, and fresh reconnect. The optional `partner-matrix` scenario prints a live allowlisted progress line such as `[2/9] IndiGo — Connect` from that run’s Maestro debug log, then a concise pass, fail, or interrupted outcome. It runs the real Android UI and existing observers against network-blocked synthetic pages for each of the nine adapters. It checks the explicit sign-in handoff, saved balance and tier, saved-session refresh, expiry when the adapter captures it, interactive fallback after the synthetic session expires, confirmed unlink, and a fresh reconnect that cannot reuse the retired profile. For IndiGo and Qatar it also checks that a permitted synthetic child frame loads but its URL cannot replace the main page. These cases require the dedicated smoke APK and disposable Supabase. Run the partner scenarios separately from the default guest and Wallet release gate; they do not contact live partners, establish access permission, or verify a real member’s login.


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

## iOS simulator smoke

The iOS simulator smoke job runs in the same nightly/manual workflow as Android, on a macOS runner. It builds a throwaway unsigned simulator app (`org.libremiles.smoke`) and runs the guest Maestro flow. Guest-only for now: the signed-in Wallet flow needs the disposable Supabase stack, which needs Docker, unavailable on macOS runners. It is not a pull-request or release gate.
