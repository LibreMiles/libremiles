#!/usr/bin/env bash
# Local synthetic release-mode build. Never install anything, sign for distribution or upload.
set -eu -o pipefail
umask 077
die() { printf '%s\n' "$*" >&2; exit 2; }
[[ $# == 3 ]] || die 'Usage: build.sh ios|android NEW_ABSOLUTE_OUTPUT EMPTY_PRIVATE_BUILD_DIR'
platform="$1"; out="$2"; build="$3"
case "$platform:$out" in ios:/*.app|android:/*.apk) ;; *) die 'Expected ios + absolute .app or android + absolute .apk.' ;; esac
root="$(cd "$(dirname "$0")/../../../.." && pwd -P)"
[[ "$build" == /* && -d "$build" && ! -L "$build" && ! -e "$out" && ! -L "$out" && -d "$(dirname "$out")" ]] || die 'Expected empty private staging and a new output path.'
build="$(cd "$build" && pwd -P)"
out="$(cd "$(dirname "$out")" && pwd -P)/$(basename "$out")"
for path in "$build" "$out"; do
  case "$path/" in "$root/"*) die 'Keep builds and artifacts outside the checkout.' ;; esac
done

# Validate the identity of the with-local-stack fixture, not just the shape of its URL.
python3 - "$build" <<'PY'
import json, os, re, stat, sys
from pathlib import Path
def check(ok, why):
    if not ok: sys.exit(why)
staging = Path(sys.argv[1])
s = staging.stat()
check(s.st_uid == os.getuid() and not (stat.S_IMODE(s.st_mode) & 0o077) and not any(staging.iterdir()),
      'Use a new empty build directory with mode 0700.')
env = os.environ
scratch = Path(env.get('DB_TEST_WORKDIR', ''))
m = re.fullmatch(r'libremiles-db-ci\.([A-Za-z0-9]{8})', scratch.name)
project = env.get('DB_TEST_PROJECT', '')
check(m and scratch.is_absolute() and scratch.is_dir() and not scratch.is_symlink()
      and project == 'libremiles_ci_' + m[1].lower(), 'Not a disposable Supabase workdir/project.')
status_file = scratch / 'status.json'
check(status_file == Path(env.get('DB_TEST_STATUS', '')) and status_file.is_file() and not status_file.is_symlink(),
      'Missing disposable fixture status.')
config = (scratch / 'supabase/config.jsonc').read_text()
check(re.search(r'^\s*"project_id"\s*:\s*"' + re.escape(project) + r'"', config, re.M),
      'Supabase config does not belong to this fixture.')
port = (scratch / 'api-port').read_text().strip()
check(re.fullmatch(r'[1-9][0-9]{0,4}', port) and 1024 <= int(port) <= 65535 and int(port) != 54321,
      'Invalid disposable API port.')
status = json.loads(status_file.read_text())
url = 'http://127.0.0.1:' + port
check(env.get('DISPOSABLE_SUPABASE_URL') == status.get('API_URL') == url, 'Fixture API endpoint differs from disposable status.')
key = env.get('DISPOSABLE_SUPABASE_PUBLISHABLE_KEY', '')
check(re.fullmatch(r'sb_publishable_[\w-]+', key) and key == status.get('PUBLISHABLE_KEY'),
      'Expected the publishable key of this disposable fixture.')
PY

# Start native tooling without any inherited app flags, CI credentials, Supabase admin or Sentry settings.
# The public key below is for this ephemeral local fixture, not a hosted environment.
keep=(PATH HOME USER LOGNAME TMPDIR JAVA_HOME ANDROID_HOME ANDROID_SDK_ROOT DEVELOPER_DIR)
clean=(env -i LANG=en_US.UTF-8)
for name in "${keep[@]}"; do
  if [[ -n "${!name:-}" ]]; then clean+=("$name=${!name}"); fi
done
clean+=(EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1 CI=true SENTRY_DISABLE_AUTO_UPLOAD=true
  EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH=true EXPO_PUBLIC_DEBUG_MODE=false
  "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$DISPOSABLE_SUPABASE_PUBLISHABLE_KEY")
if [[ "$platform" == ios ]]; then
  clean+=(EXPO_PUBLIC_IOS_PARTNER_SMOKE=true EXPO_PUBLIC_SYNTHETIC_BA_BALANCE=14500 "EXPO_PUBLIC_SUPABASE_URL=$DISPOSABLE_SUPABASE_URL")
else
  clean+=(EXPO_PUBLIC_ANDROID_PARTNER_SMOKE=true EXPO_PUBLIC_SYNTHETIC_BA_BALANCE=15600 "EXPO_PUBLIC_SUPABASE_URL=${DISPOSABLE_SUPABASE_URL/127.0.0.1/10.0.2.2}")
fi
mkdir "$build/src"
bash "$root/apps/mobile/e2e/copy-smoke-source.sh" "$build/src"
cd "$build/src"
log="$build/build.log"
# Subprocess diagnostics stay private, never in shareable stage evidence. Do not print potentially secret tool output.
stage() {
  local label="$1"; shift
  echo "[$platform build] $label"
  if ! "${clean[@]}" "$@" >> "$log" 2>&1; then
    echo "[$platform build] $label failed; diagnostics in private staging/build.log." >&2; exit 1
  fi
}
stage 'Configure isolated bundle' node - "$platform" <<'JS'
const fs = require('node:fs');
const config = require('./app.json');
const app = config.expo;
app.scheme = 'libremiles-smoke';
if (process.argv[2] === 'ios') {
  app.ios.bundleIdentifier = 'org.libremiles.smoke';
  app.ios.infoPlist ??= {};
  app.ios.infoPlist.NSAppTransportSecurity = {
    ...app.ios.infoPlist.NSAppTransportSecurity, NSAllowsLocalNetworking: true,
  };
  // Set target entitlements before linking, so Simulator gets its embedded entitlements as well as an ad hoc signature.
  app.ios.entitlements = {
    'application-identifier': app.ios.bundleIdentifier,
    'keychain-access-groups': [app.ios.bundleIdentifier],
  };
} else {
  app.android.package = 'org.libremiles.smoke';
}
fs.writeFileSync('app.json', JSON.stringify(config));
JS
stage 'Install locked mobile dependencies' npm ci --no-audit --no-fund
stage 'Generate throwaway native project' ./node_modules/.bin/expo prebuild --platform "$platform" --no-install

if [[ "$platform" == ios ]]; then
  cd ios
  stage 'Install pods' pod install
  workspaces=(./*.xcworkspace)
  [[ ${#workspaces[@]} == 1 && -d "${workspaces[0]}" ]] || die 'Expected a single generated Xcode workspace.'
  stage 'Build Release for iOS Simulator (ad hoc, no development team)' xcodebuild \
    -workspace "${workspaces[0]}" -scheme "$(basename "${workspaces[0]}" .xcworkspace)" -configuration Release \
    -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath "$build/derived" \
    CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO DEVELOPMENT_TEAM= build
  apps=("$build"/derived/Build/Products/Release-iphonesimulator/*.app)
  [[ ${#apps[@]} == 1 && -d "${apps[0]}" ]] || die 'Expected one built Simulator .app.'
  # Xcode embeds the Simulator's keychain entitlements in the executable's
  # __TEXT,__entitlements section. Duplicating them in the host code signature
  # makes SpringBoard refuse to launch the app. Sign only the outer app bundle
  # ad hoc with an empty host dictionary, leaving that section and nested code intact.
  host_ent="$build/host.entitlements"
  python3 -c 'import plistlib, sys; plistlib.dump({}, sys.stdout.buffer)' > "$host_ent"
  stage 'Sign Simulator app without host keychain entitlements' codesign --force --sign - --entitlements "$host_ent" "${apps[0]}"
  stage 'Verify simulator code signature' codesign --verify --strict "${apps[0]}"
  codesign -dv --verbose=2 "${apps[0]}" > "$build/signature.txt" 2>&1
  grep -qx 'Signature=adhoc' "$build/signature.txt" || die 'Simulator app does not have an ad hoc signature.'
  codesign -d --xml --entitlements - "${apps[0]}" > "$build/host-signature-entitlements.plist" 2>> "$log"
  stage 'Verify app identity and embedded Simulator keychain entitlements' python3 - "$build/host-signature-entitlements.plist" "${apps[0]}" <<'PY'
import plistlib
import subprocess
import sys
from pathlib import Path

bundle = 'org.libremiles.smoke'
host = Path(sys.argv[1]).read_bytes()
if host and plistlib.loads(host) != {}:
    sys.exit('Simulator app unexpectedly has host signature entitlements.')
app = Path(sys.argv[2])
info = plistlib.loads((app / 'Info.plist').read_bytes())
executable = info.get('CFBundleExecutable', '')
if (info.get('CFBundleIdentifier') != bundle or 'iPhoneSimulator' not in info.get('CFBundleSupportedPlatforms', [])
    or not executable or Path(executable).name != executable):
    sys.exit('Unexpected iOS app identity, platform, or executable.')
words = subprocess.check_output(
    ['xcrun', 'otool', '-arch', 'arm64', '-X', '-s', '__TEXT', '__entitlements', str(app / executable)],
    text=True,
)
# otool prints the section as little-endian 32-bit words on arm64. Reverse
# each word's bytes before parsing the plist; strip only linker padding.
embedded = b''.join(bytes.fromhex(word)[::-1] for line in words.splitlines() for word in line.split()[1:])
if not embedded:
    sys.exit('Missing embedded Simulator entitlements.')
ent = plistlib.loads(embedded.rstrip(b'\0'))
if ent.get('application-identifier') != bundle or ent.get('keychain-access-groups') != [bundle]:
    sys.exit('Unexpected embedded Simulator keychain entitlements.')
PY
  ditto "${apps[0]}" "$out"
else
  stage 'Restrict cleartext to disposable emulator host' python3 - <<'PY'
from pathlib import Path
from xml.etree import ElementTree as ET
ns = 'http://schemas.android.com/apk/res/android'
ET.register_namespace('android', ns)
main = Path('android/app/src/main')
manifest = main/'AndroidManifest.xml'
tree = ET.parse(manifest)
tree.getroot().find('application').set(f'{{{ns}}}networkSecurityConfig', '@xml/smoke_network')
tree.write(manifest, encoding='unicode')
config = main/'res/xml/smoke_network.xml'
config.parent.mkdir(parents=True, exist_ok=True)
config.write_text('<network-security-config><base-config cleartextTrafficPermitted="false"/>'
                  '<domain-config cleartextTrafficPermitted="true"><domain includeSubdomains="false">10.0.2.2</domain>'
                  '</domain-config></network-security-config>')
PY
  cd android
  stage 'Build ARM64 release-mode APK' ./gradlew --no-daemon --max-workers=2 :app:assembleRelease -PreactNativeArchitectures=arm64-v8a
  apk=app/build/outputs/apk/release/app-release.apk
  [[ -s "$apk" ]] || die 'Missing release-mode smoke APK.'
  cp "$apk" "$out"
fi
echo "[$platform build] Ready for isolated simulator install."
