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
temp="$(cd "$RUNNER_TEMP" && pwd -P)"
export NATIVE_SMOKE_OUTPUT="$temp/libremiles-native-smoke/attempt-$attempt"
export NATIVE_SMOKE_CI_STATE="$temp/libremiles-native-smoke-state/attempt-$attempt"
fixture="$root/supabase/tests/with-local-stack.sh"
smoke="$root/apps/mobile/e2e/android-smoke.sh"

case "$operation" in
  prepare)
    mkdir -p "$(dirname "$NATIVE_SMOKE_CI_STATE")"
    # Refuse stale markers so a failed build cannot inherit a retry decision.
    mkdir "$NATIVE_SMOKE_CI_STATE"
    bash "$fixture" --ci-prepare bash "$smoke" build || exit $?
    : > "$NATIVE_SMOKE_CI_STATE/prepared"
    ;;
  run)
    [[ -f "$NATIVE_SMOKE_CI_STATE/prepared" ]]
    : > "$NATIVE_SMOKE_CI_STATE/run-started"
    bash "$fixture" --ci-resume bash "$smoke" run || exit $?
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
  *) echo 'Expected prepare, run, or classify.' >&2; exit 2 ;;
esac
