#!/usr/bin/env bash
# iOS simulator smoke: build a throwaway unsigned simulator app and run the
# guest Maestro flow. Guest-only for now: the signed-in Wallet flow needs the
# disposable Supabase stack, which needs Docker, unavailable on macOS runners.
set -euo pipefail
umask 077

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)"
out="${NATIVE_SMOKE_OUTPUT:?Set a fresh absolute evidence directory}"
[[ "$out" == /* && ! -e "$out" ]] || { echo 'Use a fresh absolute evidence directory.' >&2; exit 1; }
mkdir -p "$out"
app_id=org.libremiles.smoke

build="$(mktemp -d "${TMPDIR:-/tmp}/libremiles-ios-smoke.XXXXXX")"
simulator_udid=
cleanup() {
  if [[ -n "$simulator_udid" ]]; then
    xcrun simctl terminate "$simulator_udid" "$app_id" >/dev/null 2>&1 || true
    xcrun simctl uninstall "$simulator_udid" "$app_id" >/dev/null 2>&1 || true
  fi
  rm -rf -- "$build"
}
trap cleanup EXIT

# Work from a throwaway copy, like the Android harness. No dotenv, no Sentry.
rsync -a --exclude='node_modules' --exclude='android' --exclude='ios' --exclude='.expo' \
  --exclude='.env*' "$root/apps/mobile/" "$build/"
(
  cd "$build"
  unset EXPO_PUBLIC_SENTRY_DSN SENTRY_AUTH_TOKEN
  export EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1 SENTRY_DISABLE_AUTO_UPLOAD=true CI=true
  export EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH=true EXPO_PUBLIC_DEBUG_MODE=false
  # Guest flow never reaches the backend; point at a loopback placeholder with
  # a synthetic publishable key so config validation passes.
  export EXPO_PUBLIC_SUPABASE_URL='http://127.0.0.1:54321'
  export EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY='sb_publishable_ios_smoke_synthetic'
  node -e 'const fs = require("node:fs"); const config = require("./app.json"); config.expo.ios.bundleIdentifier = "org.libremiles.smoke"; config.expo.scheme = "libremiles-smoke"; fs.writeFileSync("app.json", JSON.stringify(config));'
  npm ci --no-audit --no-fund
  ./node_modules/.bin/expo prebuild --platform ios --no-install
  cd ios
  pod install
  workspace="$(ls -d ./*.xcworkspace | head -1)"
  scheme="$(basename "$workspace" .xcworkspace)"
  xcodebuild -workspace "$workspace" -scheme "$scheme" -configuration Release \
    -sdk iphonesimulator -derivedDataPath "$build/derived" \
    CODE_SIGNING_ALLOWED=NO build
)
app_path="$(find "$build/derived/Build/Products/Release-iphonesimulator" -maxdepth 1 -name '*.app' | head -1)"
[[ -n "$app_path" ]] || { echo 'Simulator .app not found after build.' >&2; exit 1; }

# Pick the first available iPhone simulator and boot it.
simulator_udid="$(xcrun simctl list devices available -j | python3 -c '
import json, sys
devices = json.load(sys.stdin)["devices"]
for runtime, entries in sorted(devices.items(), reverse=True):
    if "iOS" not in runtime:
        continue
    for entry in entries:
        if entry.get("isAvailable") and "iPhone" in entry["name"]:
            print(entry["udid"])
            raise SystemExit
raise SystemExit("No available iPhone simulator")
')"
xcrun simctl boot "$simulator_udid" 2>/dev/null || true
xcrun simctl bootstatus "$simulator_udid" -b
printf 'commit=%s\nsimulator=%s\nscenario=guest-light\n' \
  "$(git -C "$root" rev-parse HEAD)" "$simulator_udid" > "$out/environment.txt"
xcrun simctl install "$simulator_udid" "$app_path"

expiry_date="$(node -p 'new Date(Date.now() + 30 * 86400000).toISOString().slice(0,10)')"
maestro --device "$simulator_udid" test \
  --test-output-dir "$out/guest-light" --debug-output "$out/guest-light/debug" \
  --format junit --output "$out/guest-light/results.xml" \
  --env "EXPIRY_DATE=$expiry_date" --env 'SMOKE_THEME=light' \
  "$root/apps/mobile/e2e/maestro/guest.yaml"
