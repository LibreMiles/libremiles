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

## Combined two-device Link fixture plan

This plan is for independent iOS and Android sessions attaching to the same owner-scoped Wallet row. It is not a live-partner pass, and it must not reuse Ashish’s running emulator, a hosted Supabase project, or live credentials.

Prerequisites before any native two-device run:

- A disposable Supabase stack from `supabase/tests/with-local-stack.sh`, never `supabase_db_milesapp`.
- A dedicated Android emulator serial that is not the currently running `emulator-5554`.
- An explicit iOS simulator UDID that is not an already booted user device, plus an unused Metro port. `make mobile-ios` must not run on occupied port 8091 or pick an active user device.
- Synthetic partner fixtures only. Each device signs in independently. No copied cookies, sessions, or membership keys.

Sequence:

1. On the original device, connect one synthetic partner membership, save the fresh observation, and confirm the cloud row exists with history.
2. Restore that Wallet on the second device. The copy stays view-only until **Link on this device**.
3. On the second device, sign in independently with the same synthetic membership and link. Confirm one row, preserved history, and no copied session.
4. Repeat with a different synthetic membership. The server match must refuse, the restored row stays view-only, and no new row is created.
5. Refresh the current balance from each linked device and confirm both sessions reflush the same canonical row.
6. Confirm history from the original observation remains after the second-device link and later refreshes.
7. **Disconnect on this device** on one session. The cloud row and the other profile stay intact. All-device Remove remains a separate action.

Do not start this native batch while the existing emulator, Metro session, or developer database would have to be restarted or cleared.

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
