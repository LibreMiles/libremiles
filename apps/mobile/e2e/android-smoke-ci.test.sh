#!/usr/bin/env bash
# Exercise the CI decision, reuse, and directory lifecycle without an emulator or Docker.
set -euo pipefail
test_dir="$(mktemp -d)"
trap 'rm -rf -- "$test_dir"' EXIT
export GITHUB_ACTIONS=true
export NATIVE_SMOKE_SCENARIO=guest-light
mkdir -p "$test_dir"/{apps/mobile/e2e,supabase/tests}
cp "$(dirname "${BASH_SOURCE[0]}")/android-smoke-ci.sh" "$test_dir/apps/mobile/e2e/"
cat > "$test_dir/supabase/tests/with-local-stack.sh" <<'STUB'
set -euo pipefail
state="$RUNNER_TEMP/libremiles-android-db.state"
case "$1" in
  --ci-prepare)
    [[ ! -e "$state" && "${FAIL_BUILD:-0}" != 1 ]] || exit 1
    echo "$NATIVE_SMOKE_CI_STATE" > "$state"
    ;;
  --ci-resume|--ci-resume-keep)
    [[ -f "$state" ]] || exit 1
    mkdir -p "$(dirname "$NATIVE_SMOKE_OUTPUT")"
    mkdir "$NATIVE_SMOKE_OUTPUT"
    touch "$NATIVE_SMOKE_OUTPUT/results.xml"
    case "${RUN_RESULT:-success}" in
      disconnected) touch "$NATIVE_SMOKE_CI_STATE/transport-lost"; exit 1 ;;
      assertion) exit 1 ;;
    esac
    [[ "$1" == --ci-resume-keep ]] || rm -f -- "$state"
    ;;
  --ci-cleanup) rm -f -- "$state" ;;
esac
STUB

smoke() {
  FAIL_BUILD="${FAIL_BUILD:-0}" RUN_RESULT="${RUN_RESULT:-success}" \
    bash "$test_dir/apps/mobile/e2e/android-smoke-ci.sh" "$@"
}
cleanup() { bash "$test_dir/supabase/tests/with-local-stack.sh" --ci-cleanup; }
reset_case() {
  RUNNER_TEMP="$(mktemp -d "$test_dir/runner.XXXXXXXX")"
  export RUNNER_TEMP GITHUB_OUTPUT="$RUNNER_TEMP/output"
  : > "$GITHUB_OUTPUT"
}
expect_retry() {
  smoke classify "$1"
  [[ "$(tail -n1 "$GITHUB_OUTPUT")" == "retry=$2" ]]
}

reset_case
if FAIL_BUILD=1 smoke prepare 1; then exit 1; fi
cleanup
expect_retry 1 false

reset_case
smoke prepare 1
first="$(cat "$RUNNER_TEMP/libremiles-android-db.state")"
# Emulator exits before invoking the run callback: the fixture is still live.
[[ -e "$RUNNER_TEMP/libremiles-android-db.state" ]]
cleanup
[[ ! -e "$RUNNER_TEMP/libremiles-android-db.state" ]]
expect_retry 1 true
smoke prepare 2
[[ "$(cat "$RUNNER_TEMP/libremiles-android-db.state")" != "$first" ]]
smoke run 2
cleanup
[[ -f "$RUNNER_TEMP/libremiles-native-smoke/guest-light/attempt-1/failure-classification.txt" ]]
[[ -f "$RUNNER_TEMP/libremiles-native-smoke/guest-light/attempt-2/results.xml" ]]

reset_case
smoke prepare 1
if RUN_RESULT=disconnected smoke run 1; then exit 1; fi
cleanup
expect_retry 1 true
smoke prepare 2
if RUN_RESULT=disconnected smoke run 2; then exit 1; fi
cleanup
expect_retry 2 false
[[ -f "$RUNNER_TEMP/libremiles-native-smoke/guest-light/attempt-1/results.xml" ]]
[[ -f "$RUNNER_TEMP/libremiles-native-smoke/guest-light/attempt-2/results.xml" ]]

reset_case
smoke prepare 1
if RUN_RESULT=assertion smoke run 1; then exit 1; fi
cleanup
expect_retry 1 false

reset_case
smoke prepare 1
smoke run 1
cleanup
# The action itself failed after the test command succeeded.
expect_retry 1 false

# A second flow in the same job reuses the fixture and APK the first flow built.
reset_case
NATIVE_SMOKE_SCENARIO=wallet-add smoke prepare 1
NATIVE_SMOKE_SCENARIO=wallet-restore smoke reuse 1
NATIVE_SMOKE_SCENARIO=wallet-restore smoke run 1
[[ -f "$RUNNER_TEMP/libremiles-native-smoke/wallet-restore/attempt-1/results.xml" ]]
[[ -f "$RUNNER_TEMP/libremiles-native-smoke-state/wallet-add/attempt-1/prepared" ]]
NATIVE_SMOKE_SCENARIO=wallet-restore smoke classify 1 >/dev/null
cleanup

# Reuse without a live fixture is refused instead of running against nothing.
reset_case
if NATIVE_SMOKE_SCENARIO=wallet-restore smoke reuse 1; then exit 1; fi
cleanup

# One scenario per attempt, so two flows cannot overwrite each other's markers.
reset_case
if NATIVE_SMOKE_SCENARIO=wallet smoke prepare 1; then exit 1; fi

echo 'Passed Android smoke build, boot, retry, assertion, reuse, and action-teardown cases.'
