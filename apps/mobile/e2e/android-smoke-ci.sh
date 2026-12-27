#!/usr/bin/env bash
# Decision markers are not APK or app evidence; they distinguish emulator
# launch failure from a failed build, test, or fixture.
set -euo pipefail
umask 077

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)"
operation="${1:-}"
attempt="${2:-}"
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_TEMP:-}" == /* && -d "$RUNNER_TEMP" ]] || {
  echo 'Android smoke attempts require an ephemeral GitHub Actions runner.' >&2; exit 2;
}
case "$attempt" in 1|2) ;; *) echo 'Expected attempt 1 or 2.' >&2; exit 2 ;; esac
# One scenario per attempt, so a job that boots an emulator twice (the signed-in
# Wallet pair) keeps separate markers and separate evidence for each flow.
scenario="${NATIVE_SMOKE_SCENARIO:?Select one smoke scenario for this attempt}"
case "$scenario" in
  guest-light|guest-dark|wallet-add|wallet-restore) ;;
  *) echo 'Expected one of guest-light, guest-dark, wallet-add, or wallet-restore.' >&2; exit 2 ;;
esac
temp="$(cd "$RUNNER_TEMP" && pwd -P)"
export NATIVE_SMOKE_OUTPUT="$temp/libremiles-native-smoke/$scenario/attempt-$attempt"
export NATIVE_SMOKE_CI_STATE="$temp/libremiles-native-smoke-state/$scenario/attempt-$attempt"
fixture="$root/supabase/tests/with-local-stack.sh"
smoke="$root/apps/mobile/e2e/android-smoke.sh"
fixture_state="$temp/libremiles-android-db.state"

case "$operation" in
  prepare)
    mkdir -p "$(dirname "$NATIVE_SMOKE_CI_STATE")"
    # Refuse stale markers so a failed build cannot inherit a retry decision.
    mkdir "$NATIVE_SMOKE_CI_STATE"
    bash "$fixture" --ci-prepare bash "$smoke" build || exit $?
    : > "$NATIVE_SMOKE_CI_STATE/prepared"
    ;;
  reuse)
    # A later flow in the same job boots a new emulator against the fixture and
    # APK the earlier flow already prepared. Nothing is rebuilt or restarted.
    [[ -f "$fixture_state" ]] || { echo 'No prepared fixture to reuse.' >&2; exit 2; }
    mkdir -p "$(dirname "$NATIVE_SMOKE_CI_STATE")"
    mkdir "$NATIVE_SMOKE_CI_STATE"
    : > "$NATIVE_SMOKE_CI_STATE/prepared"
    ;;
  run)
    [[ -f "$NATIVE_SMOKE_CI_STATE/prepared" ]]
    : > "$NATIVE_SMOKE_CI_STATE/run-started"
    # Keep the disposable stack up: a later flow in this job may reuse it.
    bash "$fixture" --ci-resume-keep bash "$smoke" run || exit $?
    # The emulator runner can also report a post-flow shutdown failure. That
    # isn't an in-flight transport failure, so don't run the assertions again.
    : > "$NATIVE_SMOKE_CI_STATE/run-finished"
    ;;
  classify)
    retry=false
    if [[ ! -f "$NATIVE_SMOKE_CI_STATE/prepared" ]]; then
      reason='Build or fixture setup did not complete; not retrying.'
    elif [[ ! -f "$NATIVE_SMOKE_CI_STATE/run-started" ]]; then
      reason='Emulator launch/boot did not reach the run script.'
      retry=true
    elif [[ -f "$NATIVE_SMOKE_CI_STATE/run-finished" ]]; then
      reason='Emulator action failed after the scenario completed; not retrying.'
    elif [[ -f "$NATIVE_SMOKE_CI_STATE/transport-lost" ]]; then
      reason='ADB or Maestro lost the selected emulator.'
      retry=true
    else
      reason='Assertion, fixture, or unclassified failure; not retrying.'
    fi
    if [[ "$retry" == true ]]; then
      if [[ "$attempt" == 1 ]]; then
        reason="$reason Retrying once on a fresh emulator and fixture."
      else
        reason="$reason Retry already used."
        retry=false
      fi
    fi
    mkdir -p "$NATIVE_SMOKE_OUTPUT"
    printf '%s\n' "$reason" | tee "$NATIVE_SMOKE_OUTPUT/failure-classification.txt"
    printf 'retry=%s\n' "$retry" >> "${GITHUB_OUTPUT:?Missing Actions step output}"
    ;;
  *) echo 'Expected prepare, reuse, run, or classify.' >&2; exit 2 ;;
esac
