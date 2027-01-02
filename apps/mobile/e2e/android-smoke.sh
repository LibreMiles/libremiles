#!/usr/bin/env bash
set -euo pipefail
umask 077

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)"
phase="${1:-local}"
case "$phase" in
  local) ;;
  build|run)
    [[ "${GITHUB_ACTIONS:-}" == true && -n "${DB_TEST_WORKDIR:-}" && -n "${NATIVE_SMOKE_ABI:-}" ]] || {
      echo 'Separate build/run requires the registered GitHub Actions fixture and an ABI.' >&2; exit 2;
    }
    ;;
  *) echo 'Expected local, build, or run.' >&2; exit 2 ;;
esac
scenario="${NATIVE_SMOKE_SCENARIO:-all}"
case "$scenario" in
  all|guest-light|guest-dark|wallet|wallet-add|wallet-restore|partner-synthetic|partner-matrix) ;;
  *) echo 'NATIVE_SMOKE_SCENARIO must be guest-light, guest-dark, wallet, wallet-add, wallet-restore, partner-synthetic, partner-matrix, or all.' >&2; exit 2 ;;
esac
case "$phase:$scenario" in
  local:wallet-add|local:wallet-restore)
    echo 'Use NATIVE_SMOKE_SCENARIO=wallet locally so add and restore use the same disposable fixture.' >&2
    exit 2
    ;;
esac
build_id="$root/apps/mobile/e2e/android-smoke-build-id.mjs"
variant="$(node "$build_id" variant "$scenario")"
if [[ "$phase" != local && "$variant" != stock ]]; then
  echo 'Partner fixture APKs may only run as separate local smoke scenarios.' >&2
  exit 2
fi
app_id=org.libremiles.smoke
api="${DISPOSABLE_SUPABASE_URL:?Use supabase/tests/with-local-stack.sh}"
key="${DISPOSABLE_SUPABASE_PUBLISHABLE_KEY:?Use supabase/tests/with-local-stack.sh}"
[[ "$api" =~ ^http://127\.0\.0\.1:[1-9][0-9]{0,4}$ && "$key" =~ ^sb_publishable_[A-Za-z0-9_-]+$ ]] || {
  echo 'Refusing any backend other than the disposable loopback stack with its publishable key.' >&2; exit 1;
}
mark_transport_lost() {
  if [[ "$phase" == run ]]; then
    : > "${NATIVE_SMOKE_CI_STATE:?Run CI smoke through android-smoke-ci.sh}/transport-lost"
  fi
}

adb_transport_lost() {
  local state
  state="$("${device[@]}" get-state 2>&1)" || true
  case "$state" in
    offline|'error: device offline'|"error: device '$serial' not found"|'error: no devices/emulators found') return 0 ;;
    *) return 1 ;;
  esac
}

probe_device() {
  if ! "${device[@]}" "$@"; then
    if adb_transport_lost; then mark_transport_lost; fi
    return 1
  fi
}

if [[ "$phase" == build ]]; then
  abi="$NATIVE_SMOKE_ABI"
else
  out="${NATIVE_SMOKE_OUTPUT:?Set a fresh absolute evidence directory}"
  serial="${NATIVE_SMOKE_SERIAL:?Select a disposable emulator (for example emulator-5554)}"
  [[ "$out" == /* && ! -e "$out" ]] || { echo 'Use a fresh absolute evidence directory.' >&2; exit 1; }
  [[ "$serial" =~ ^emulator-[0-9]+$ ]] || { echo 'Only a disposable Android emulator is supported.' >&2; exit 1; }
  device=(adb -s "$serial")
  [[ "$(probe_device shell getprop ro.kernel.qemu | tr -d '\r')" == 1 ]]
  abi="$(probe_device shell getprop ro.product.cpu.abi | tr -d '\r')"
  packages="$(probe_device shell pm list packages "$app_id" | tr -d '\r')"
  if grep -Fxq "package:$app_id" <<< "$packages"; then
    echo "Use a fresh emulator: $app_id is already installed." >&2
    exit 1
  fi
fi
case "$abi" in x86_64|arm64-v8a) ;; *) echo "Unsupported emulator ABI: $abi" >&2; exit 1;; esac

host_snapshot() {
  # Linux CI only. Record process names, not command lines or credentials.
  [[ -r /proc/meminfo && -r /proc/self/cgroup ]] || return 0
  {
    printf '\n--- %s %s ---\n' "$(date -u +%FT%TZ)" "$1"
    grep -E '^(MemAvailable|SwapFree):' /proc/meminfo || true
    local relative group
    relative="$(awk -F: '$1 == 0 {print $3}' /proc/self/cgroup)"
    for group in /sys/fs/cgroup "/sys/fs/cgroup$relative"; do
      if [[ -r "$group/memory.events" ]]; then
        printf 'cgroup %s\n' "$group"
        grep -E '^(oom|oom_kill|oom_group_kill|high|max) ' "$group/memory.events" || true
      fi
    done
    ps -eo pid,ppid,stat,rss,etime,comm | awk 'NR == 1 || $6 ~ /^(qemu|emulator|adb|java)/' || true
  } >> "$out/host-diagnostics.txt"
}

build=
installed=false
record_host=false
cleanup() {
  if [[ "$record_host" == true ]]; then host_snapshot cleanup || true; fi
  if [[ "$installed" == true && "$("${device[@]}" get-state 2>/dev/null)" == device ]]; then
    "${device[@]}" uninstall "$app_id" >/dev/null || true
  fi
  if [[ -n "$build" ]]; then rm -rf -- "$build"; fi
}
trap cleanup EXIT

fixture_expiry() {
  node -p 'new Date(Date.now() + 30 * 86400000).toISOString().slice(0,10)'
}

fixture_fingerprint() {
  node "$build_id" fingerprint "$abi" "$variant" "$1"
}

build_apk() {
  build="$(mktemp -d "${TMPDIR:-/tmp}/libremiles-android-smoke.XXXXXX")"
  # Work from a throwaway copy. Do not build from existing native folders or dotenv files.
  bash "$root/apps/mobile/e2e/copy-smoke-source.sh" "$build"
  (
    cd "$build"
    unset EXPO_PUBLIC_SENTRY_DSN SENTRY_AUTH_TOKEN
    export EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1 SENTRY_DISABLE_AUTO_UPLOAD=true CI=true
    export EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH=true EXPO_PUBLIC_DEBUG_MODE=false
    unset EXPO_PUBLIC_ANDROID_PARTNER_SMOKE
    if [[ "$variant" == partner-fixtures ]]; then export EXPO_PUBLIC_ANDROID_PARTNER_SMOKE=true; fi
    export EXPO_PUBLIC_SUPABASE_URL="${api/127.0.0.1/10.0.2.2}"
    export EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY="$key"
    node -e 'const fs = require("node:fs"); const config = require("./app.json"); config.expo.android.package = "org.libremiles.smoke"; config.expo.scheme = "libremiles-smoke"; fs.writeFileSync("app.json", JSON.stringify(config));'
    npm ci --no-audit --no-fund
    ./node_modules/.bin/expo prebuild --platform android --no-install
    # Only the throwaway APK can send cleartext, and only to the emulator host alias.
    python3 - <<'PY'
from pathlib import Path
from xml.etree import ElementTree

android = 'http://schemas.android.com/apk/res/android'
ElementTree.register_namespace('android', android)
main = Path('android/app/src/main')
manifest = main / 'AndroidManifest.xml'
tree = ElementTree.parse(manifest)
tree.getroot().find('application').set(f'{{{android}}}networkSecurityConfig', '@xml/smoke_network')
tree.write(manifest, encoding='unicode')
config = main / 'res/xml/smoke_network.xml'
config.parent.mkdir(parents=True, exist_ok=True)
config.write_text('''<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
  <domain-config cleartextTrafficPermitted="true"><domain includeSubdomains="false">10.0.2.2</domain></domain-config>
</network-security-config>
''')
PY
    cd android
    ./gradlew --no-daemon --max-workers=2 ":app:assembleRelease" "-PreactNativeArchitectures=$abi"
  )
  apk="$build/android/app/build/outputs/apk/release/app-release.apk"
}
case "$phase" in
  build)
    build_apk
    cp "$apk" "$DB_TEST_WORKDIR/android-smoke.apk"
    fixture_fingerprint "$DB_TEST_WORKDIR/android-smoke.apk" > "$DB_TEST_WORKDIR/android-smoke-build-id"
    fixture_expiry > "$DB_TEST_WORKDIR/android-smoke-expiry"
    exit 0
    ;;
  run)
    apk="$DB_TEST_WORKDIR/android-smoke.apk"
    [[ "$abi" == "$NATIVE_SMOKE_ABI" && -s "$apk" && -s "$DB_TEST_WORKDIR/android-smoke-build-id" ]] \
      && [[ "$(cat "$DB_TEST_WORKDIR/android-smoke-build-id")" == "$(fixture_fingerprint "$apk")" ]] || {
      echo 'The prebuilt smoke APK does not match this build variant, emulator ABI, and disposable backend.' >&2; exit 2;
    }
    ;;
  local) build_apk ;;
esac
mkdir -p "$out"
record_host=true
host_snapshot before-install || true
android_version="$(probe_device shell getprop ro.build.version.release | tr -d '\r')"
printf 'commit=%s\nemulator=%s\nandroid=%s\nabi=%s\nbackend=disposable-local-supabase\nscenario=%s\n' \
  "$(git -C "$root" rev-parse HEAD)" "$serial" \
  "$android_version" "$abi" "$scenario" > "$out/environment.txt"
probe_device install "$apk"
installed=true

flow_dir="$root/apps/mobile/e2e/maestro"
if [[ "$phase" == run ]]; then
  # The add and restore lanes (and restore retries) share this exact date and stack.
  expiry_date="$(cat "$DB_TEST_WORKDIR/android-smoke-expiry")"
else
  expiry_date="$(fixture_expiry)"
fi
[[ "$expiry_date" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]]
# Wait briefly only for an already-selected disposable emulator to reconnect.
wait_for_emulator() {
  local stable=0 attempt
  for ((attempt = 0; attempt < 15; attempt++)); do
    if [[ "$("${device[@]}" get-state 2>/dev/null)" == device ]]; then
      stable=$((stable + 1))
      if (( stable >= 3 )); then return 0; fi
    else
      stable=0
    fi
    sleep 1
  done
  return 1
}

print_junit_failures() {
  local dir="$1" report="$1/results.xml"
  [[ -s "$report" ]] || return 0
  # Keep the primary failures visible without dumping the report or any
  # arbitrary details Maestro logged around them. Every failure is recorded,
  # not only the assertion-family messages, so the step summary can name the
  # command that failed.
  python3 - "$report" > "$dir/junit-failure.txt" <<'PYTHON'
import re
import sys
import xml.etree.ElementTree as ET

try:
    failures = ET.parse(sys.argv[1]).iter('failure')
except (OSError, ET.ParseError):
    sys.exit(0)

for failure in failures:
    message = (failure.text or failure.get('message', '')).strip()
    first_line = message.splitlines()[0] if message else ''
    clean = re.sub(r'[\x00-\x1f\x7f]', ' ', first_line)
    if clean and not re.search(r'token|password|secret|key|https?://', clean, re.I):
        print('JUnit: ' + clean[:500])
PYTHON
  [[ -s "$dir/junit-failure.txt" ]] && cat "$dir/junit-failure.txt" >&2
  return 0
}

run_flow_attempt() {
  local flow="$1" dir="$2" theme="$3" rc=0 logcat_pid crash_pid log
  mkdir -p "$dir" || return
  host_snapshot "before-$flow" || true
  # Stream before Maestro starts: a vanished emulator cannot answer a later
  # logcat dump and adb can wait indefinitely for that missing device.
  "${device[@]}" logcat -T 1 -b main -b system -v threadtime \
    AndroidRuntime:E ActivityManager:I ActivityTaskManager:I ReactNativeJS:W '*:S' \
    > "$dir/logcat.txt" 2>&1 &
  logcat_pid=$!
  "${device[@]}" logcat -T 1 -b crash -v threadtime '*:V' \
    > "$dir/crash-logcat.txt" 2>&1 &
  crash_pid=$!
  maestro_cmd=(
    maestro --device "$serial" test
    --test-output-dir "$dir" --debug-output "$dir/debug"
    --format junit --output "$dir/results.xml" --env "EXPIRY_DATE=$expiry_date"
    --env "EXPIRY_MONTH=${expiry_date%-*}" --env "SMOKE_THEME=$theme" "$flow_dir/$flow.yaml"
  )
  if [[ "$flow" == partner-synthetic-matrix ]]; then
    node "$root/apps/mobile/e2e/partner-matrix-progress.mjs" \
      --debug-output "$dir/debug" -- "${maestro_cmd[@]}" || rc=$?
  else
    "${maestro_cmd[@]}" || rc=$?
  fi
  kill "$logcat_pid" "$crash_pid" 2>/dev/null || true
  wait "$logcat_pid" "$crash_pid" 2>/dev/null || true
  host_snapshot "after-$flow-exit-$rc" || true
  if (( rc != 0 )); then
    echo "Maestro failed in $dir (exit $rc); see the Maestro debug log and logcat." >&2
    print_junit_failures "$dir" || true
    log="$(find "$dir" -type f -name maestro.log -print -quit)"
    if [[ -n "$log" ]]; then
      # Report relevant lines without exposing test-session credentials or
      # printing raw workflow commands. The raw synthetic log is an artifact.
      LC_ALL=C grep -E 'Command execution|Device server died|device offline|device .* not found' "$log" \
        | LC_ALL=C grep -Eiv 'token|password|secret|key|https?://' \
        | tail -20 | tr -d '\000-\011\013-\037\177' | sed 's/^/Maestro: /' >&2 || true
    fi
    return "$rc"
  fi
}

is_driver_disconnect() {
  local dir="$1" log
  # Inspect the primary test failure, not screenshots captured after an
  # assertion. Only a confirmed transport loss counts as the emulator going
  # away: a failed tapOn, scrollUntilVisible, extendedWaitUntil or
  # assertVisible is an app or flow failure even when the emulator also drops
  # during teardown, and a generic timeout demonstrates nothing.
  if [[ -s "$dir/results.xml" ]]; then
    if grep -F 'Device server died during ' "$dir/results.xml" \
      | grep -F "on $serial " | grep -F 'StatusRuntimeException: UNAVAILABLE' >/dev/null; then
      return 0
    fi
    if grep -Fq '<failure' "$dir/results.xml"; then
      return 1
    fi
  fi
  log="$(find "$dir" -type f -name maestro.log -print -quit)"
  [[ -n "$log" ]] || return 1
  grep -F '[Command execution]' "$log" \
    | grep -F "Command failed (host:transport:$serial): device " \
    | grep -E '(offline|not found)$' >/dev/null
}

run_flow() {
  local flow="$1" name="$2" theme="${3:-light}" rc=0
  run_flow_attempt "$flow" "$out/$name" "$theme" || rc=$?
  if (( rc == 0 )); then return 0; fi
  if is_driver_disconnect "$out/$name"; then
    if [[ "$phase" == run ]]; then
      # The workflow restarts the entire scenario with a new emulator, APK,
      # and empty backend. No partially completed Wallet writes are replayed.
      mark_transport_lost
    elif [[ "$flow" == guest ]] && wait_for_emulator; then
      # Only local read-only guest sessions retry in place after reconnecting.
      echo "Maestro lost the Android driver in $name. Retrying once in a fresh session." >&2
      run_flow_attempt "$flow" "$out/$name/retry" "$theme"
      return
    fi
  fi
  return "$rc"
}

run_selected_scenario() {
  case "$scenario" in
    guest-light) run_flow guest guest-light light ;;
    guest-dark) run_flow guest guest-dark dark ;;
    partner-synthetic) run_flow partner-synthetic partner-synthetic ;;
    partner-matrix) run_flow partner-synthetic-matrix partner-matrix ;;
    wallet-add)
      run_flow wallet-add wallet-add
      # Keep the app alive until its queued write has reached Supabase. The
      # restore emulator cannot recover writes from an uninstalled app.
      node "$root/apps/mobile/e2e/wait-wallet-upload.mjs" "$expiry_date"
      ;;
    wallet-restore)
      # The add flow ran on an earlier emulator; wait for its write to reach the
      # disposable stack before clearing app data and restoring.
      node "$root/apps/mobile/e2e/wait-wallet-upload.mjs" "$expiry_date"
      run_flow wallet-restore wallet-restore
      ;;
    wallet)
      run_flow wallet-add wallet-add
      node "$root/apps/mobile/e2e/wait-wallet-upload.mjs" "$expiry_date"
      run_flow wallet-restore wallet-restore
      ;;
    all)
      run_flow guest guest-light light
      run_flow guest guest-dark dark
      run_flow wallet-add wallet-add
      node "$root/apps/mobile/e2e/wait-wallet-upload.mjs" "$expiry_date"
      run_flow wallet-restore wallet-restore
      ;;
  esac
}

run_selected_scenario
