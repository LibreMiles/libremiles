# Native smoke and release evidence

The [Android native smoke workflow](https://github.com/LibreMiles/libremiles/actions/workflows/android-smoke.yml) runs nightly on the default branch (00:47 IST), can be run manually from the Actions tab, and is a **required pre-release quality gate**: the manual Release workflow calls it via `workflow_call` on `main` first, and only opens the version-bump PR (leading to tag + draft release) if all scenarios pass. It deliberately does not run on pull requests: emulator boot on free runners is slow and occasionally loses the device mid-flow, so it is not a PR or required check. Each scenario retries the emulator once before failing. It runs three independent jobs (guest light, guest dark, and signed-in Wallet); each starts a disposable Supabase stack and finishes building a throwaway APK (`org.libremiles.smoke`) before booting a fresh emulator. The test verifies that the APK was built for that exact fixture and emulator ABI; it is never uploaded. The workflow does not deploy, use hosted keys or upload an APK.

## What the Android emulator checks

- Guest Wallet is read-only and has example expiries. The guest flow runs in both in-app appearances and records screenshots.
- The synthetic local-dev user signs in. A manual Wallet account and its exact-day expiry appear in the app.
- The harness waits for the balance and date through the real local Auth/PostgREST API. It then clears app data, signs in again, and checks that the restored account appears in Wallet and its expiry appears in Expiries.

These checks do not cover Google OAuth, physical-device behavior, release signing, accessibility services, or live partner login. The current partner browser pilots are iOS-only. Android smoke does not claim fixture-based airline sync; use the parser and Wallet regression tests for that contract until a native iOS fixture path is available. Screenshots are comparison evidence, not automated pixel matching. Each job’s evidence artifact includes Maestro debug logs, filtered launch logcat, and the full crash buffer streamed from before each flow starts. The job prints relevant credential-filtered failure lines. The artifact also records Linux process and memory snapshots around each flow so a lost emulator can be distinguished from an app assertion. If the read-only guest flow loses its Maestro driver, it retries once in a new session after ADB reconnects. App assertion failures and signed-in flows are not retried. Startup dismisses only the Android system ANR titled “Pixel Launcher isn’t responding”; it leaves LibreMiles ANRs and the app’s normal assertions untouched.

## Run on a disposable local Android emulator

Install Node 24, JDK 17, Android build tools/platform tools, a Docker-compatible runtime, and [Maestro CLI 2.14.0](https://github.com/mobile-dev-inc/Maestro/releases/tag/cli-2.14.0). Boot a **fresh emulator**, not an active emulator or real phone. Find its serial using `adb devices`, then run from the repo root:

```sh
export NATIVE_SMOKE_SERIAL=emulator-5554  # replace with the disposable serial
export NATIVE_SMOKE_OUTPUT="$(mktemp -d)/results"
# Optional: NATIVE_SMOKE_SCENARIO=guest-light, guest-dark, or wallet (default: all).
bash supabase/tests/with-local-stack.sh bash apps/mobile/e2e/android-smoke.sh
```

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
| Each platform being shipped | Guest and signed-in entry, changed Wallet/Feed flows, offline/reconnect | NOT RUN | |
| Disposable local and separate staging | Migration and API suite for any backend change | NOT RUN | |

Label simulator/emulator, browser, disposable local Supabase, and hosted staging evidence separately. Build and test before public release: publishing a stable GitHub release can trigger the production database workflow.
