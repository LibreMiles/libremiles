#!/usr/bin/env bash
set -euo pipefail
umask 077

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)"
out="${NATIVE_SMOKE_OUTPUT:?Set a fresh absolute evidence directory}"
serial="${NATIVE_SMOKE_SERIAL:?Select a disposable emulator (for example emulator-5554)}"
app_id=org.libremiles.smoke
api="${DISPOSABLE_SUPABASE_URL:?Use supabase/tests/with-local-stack.sh}"
key="${DISPOSABLE_SUPABASE_PUBLISHABLE_KEY:?Use supabase/tests/with-local-stack.sh}"
[[ "$out" == /* && ! -e "$out" ]] || { echo 'Use a fresh absolute evidence directory.' >&2; exit 1; }
[[ "$serial" =~ ^emulator-[0-9]+$ ]] || { echo 'Only a disposable Android emulator is supported.' >&2; exit 1; }
[[ "$api" =~ ^http://127\.0\.0\.1:[1-9][0-9]{0,4}$ && "$key" =~ ^sb_publishable_[A-Za-z0-9_-]+$ ]] || {
  echo 'Refusing any backend other than the disposable loopback stack with its publishable key.' >&2; exit 1;
}
device=(adb -s "$serial")
[[ "$("${device[@]}" shell getprop ro.kernel.qemu | tr -d '\r')" == 1 ]]
abi="$("${device[@]}" shell getprop ro.product.cpu.abi | tr -d '\r')"
case "$abi" in x86_64|arm64-v8a) ;; *) echo "Unsupported emulator ABI: $abi" >&2; exit 1;; esac
packages="$("${device[@]}" shell pm list packages "$app_id" | tr -d '\r')"
if grep -Fxq "package:$app_id" <<< "$packages"; then
  echo "Use a fresh emulator: $app_id is already installed." >&2
  exit 1
fi

build="$(mktemp -d "${TMPDIR:-/tmp}/libremiles-android-smoke.XXXXXX")"
installed=false
cleanup() {
  if [[ "$installed" == true ]]; then
    "${device[@]}" uninstall "$app_id" >/dev/null || true
  fi
  rm -rf "$build"
}
trap cleanup EXIT

mkdir -p "$out"
printf 'commit=%s\nemulator=%s\nandroid=%s\nabi=%s\nbackend=disposable-local-supabase\n' \
  "$(git -C "$root" rev-parse HEAD)" "$serial" \
  "$("${device[@]}" shell getprop ro.build.version.release | tr -d '\r')" "$abi" > "$out/environment.txt"

# Work from a throwaway copy. Do not build from existing native folders or dotenv files.
rsync -a --exclude='node_modules' --exclude='android' --exclude='ios' --exclude='.expo' \
  --exclude='.env*' "$root/apps/mobile/" "$build/"
(
  cd "$build"
  unset EXPO_PUBLIC_SENTRY_DSN SENTRY_AUTH_TOKEN
  export EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1 SENTRY_DISABLE_AUTO_UPLOAD=true CI=true
  export EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH=true EXPO_PUBLIC_DEBUG_MODE=false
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
"${device[@]}" install "$build/android/app/build/outputs/apk/release/app-release.apk"
installed=true

flow_dir="$root/apps/mobile/e2e/maestro"
expiry_date="$(node -p 'new Date(Date.now() + 30 * 86400000).toISOString().slice(0,10)')"
run_flow() {
  local flow="$1" name="$2" theme="${3:-light}"
  mkdir -p "$out/$name"
  local rc=0
  maestro --device "$serial" test \
    --test-output-dir "$out/$name" --debug-output "$out/$name/debug" \
    --format junit --output "$out/$name/results.xml" --env "EXPIRY_DATE=$expiry_date" \
    --env "SMOKE_THEME=$theme" "$flow_dir/$flow.yaml" || rc=$?
  if (( rc != 0 )); then
    # Capture before uninstall or the CI action stops the emulator. Limit the
    # capture to crash and launch diagnostics on the synthetic test device.
    "${device[@]}" logcat -d -t 1500 -b main -b system -b crash -v threadtime \
      AndroidRuntime:E ActivityManager:I ActivityTaskManager:I ReactNativeJS:W '*:S' \
      > "$out/$name/logcat.txt" 2>&1 || true
    echo "Maestro failed in $name (exit $rc); see the Maestro debug log and logcat in $out/$name." >&2
    return "$rc"
  fi
}

run_flow guest guest-light light
run_flow guest guest-dark dark
run_flow wallet-add wallet-add
node "$root/apps/mobile/e2e/wait-wallet-upload.mjs" "$expiry_date"
run_flow wallet-restore wallet-restore
