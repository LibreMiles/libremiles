#!/usr/bin/env bash
set -euo pipefail
test_dir="$(mktemp -d)"
trap 'rm -rf -- "$test_dir"' EXIT
source="$test_dir/source"
build="$test_dir/build"
mkdir -p "$source"/{android,ios,node_modules,.expo} "$source"/modules/partner-session/{ios,android}
touch "$source"/{android/stale,ios/stale,node_modules/stale,.expo/stale,.env.local} \
  "$source"/modules/partner-session/{ios/PartnerSession.podspec,android/build.gradle,ios/.env.test}
bash "$(dirname "${BASH_SOURCE[0]}")/copy-smoke-source.sh" "$build" "$source"
for path in android ios node_modules .expo .env.local modules/partner-session/ios/.env.test; do
  [[ ! -e "$build/$path" ]]
done
test -f "$build/modules/partner-session/ios/PartnerSession.podspec"
test -f "$build/modules/partner-session/android/build.gradle"
echo 'Smoke copies preserve both Expo module implementations and exclude generated app projects and dotenv files.'
