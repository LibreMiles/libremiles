#!/bin/bash
# Run from a LibreMiles checkout on an Apple Silicon Mac, with Xcode and a matching
# iOS simulator runtime installed. Only a simulator created by this script is used.
# Usage: [IOS_RUNTIME_ID=...] [IOS_DEVICE_TYPE=...] bash "$0" [repository root]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
src=$(cd "${1:-$(git -C "$here" rev-parse --show-toplevel)}" && pwd)
reg="$src/apps/mobile/modules/partner-session/ios/PartnerStoreRegistry.swift"
data="$src/apps/mobile/modules/partner-session/ios/PartnerWebsiteData.swift"
[[ -r $reg && -r $data ]]
scratch=$(mktemp -d "${TMPDIR:-/tmp}/libremiles-store-qa.XXXXXX")
echo "Evidence: $scratch"
cp "$here/PartnerStoreFixture.swift" "$scratch/"
cd "$scratch"
app="$PWD/Stage2QAFixture.app"
mkdir -p "$app" "$PWD/swift-cache"
cat > "$app/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>org.libremiles.stage2.syntheticqa</string>
<key>CFBundleName</key><string>Stage2QAFixture</string>
<key>CFBundleDisplayName</key><string>Stage 2 Synthetic QA</string>
<key>CFBundleExecutable</key><string>Stage2QAFixture</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string><key>CFBundleShortVersionString</key><string>1.0</string>
<key>MinimumOSVersion</key><string>17.0</string><key>LSRequiresIPhoneOS</key><true/>
<key>UIDeviceFamily</key><array><integer>1</integer></array>
<key>UILaunchScreen</key><dict/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
shasum -a 256 "$reg" "$data" PartnerStoreFixture.swift > source-sha256.txt
git -C "$src" rev-parse HEAD > source-head.txt
sdk=$(xcrun --sdk iphonesimulator --show-sdk-path)
xcrun --sdk iphonesimulator swiftc -parse-as-library -swift-version 5 -module-name Stage2QAFixture -module-cache-path "$PWD/swift-cache" -target arm64-apple-ios17.0-simulator -sdk "$sdk" PartnerStoreFixture.swift "$reg" "$data" -framework Foundation -framework UIKit -framework WebKit -o "$app/Stage2QAFixture"
codesign --force --sign - "$app"
xcrun vtool -show-build "$app/Stage2QAFixture" | tee target.txt

cat >serve.py <<'PYTHON'
import sys, os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path!='/fixture': self.send_error(404);return
        b=b'<!doctype html><title>Synthetic LibreMiles Store Fixture</title><p>Loopback-only fixture.</p>'
        self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8');self.send_header('Cache-Control','no-store');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b)
    def log_message(self,*args): pass
server=ThreadingHTTPServer(('127.0.0.1',int(sys.argv[1])),Page)
(Path(__file__).parent/'fixture-port').write_text(str(server.server_address[1]))
server.serve_forever()
PYTHON
bundle=org.libremiles.stage2.syntheticqa
runtime=${IOS_RUNTIME_ID:-com.apple.CoreSimulator.SimRuntime.iOS-26-5}
deviceType=${IOS_DEVICE_TYPE:-com.apple.CoreSimulator.SimDeviceType.iPhone-17}
device=''; srv=''
finish() {
  [[ -z "$srv" ]] || kill "$srv" 2>/dev/null || true
  if [[ "$device" =~ ^[A-Fa-f0-9-]{36}$ ]]; then
    xcrun simctl shutdown "$device" >/dev/null 2>&1 || true
    xcrun simctl delete "$device" || true
  fi
}
trap finish EXIT
trap 'exit 130' INT TERM
device=$(xcrun simctl create "LibreMiles Stage2 QA $(basename "$scratch")" "$deviceType" "$runtime")
[[ "$device" =~ ^[A-Fa-f0-9-]{36}$ ]]
python3 serve.py 0 & srv=$!
for _ in {1..60}; do [[ -s fixture-port ]] && break; sleep .2; done
port=$(cat fixture-port)
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$PWD/Stage2QAFixture.app"
container=$(xcrun simctl get_app_container "$device" "$bundle" data)
for phase in seed resume recover; do
  out="$container/Documents/stage2-$phase.json"
  [[ ! -e "$out" ]] || { echo "Refusing reuse of old QA result"; exit 1; }
  xcrun simctl launch --terminate-running-process "$device" "$bundle" --stage2-phase "$phase" --stage2-port "$port"
  for _ in {1..130}; do [[ -s "$out" ]] && break; sleep 1; done
  [[ -s "$out" ]] || { echo "Timed out: $phase"; exit 1; }
  cp "$out" "./result-$phase.json"
  python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d["phase"], d["status"], len(d["checks"]),"checks", d["error"]); print("\n".join(d["checks"])); sys.exit(d["status"]!="PASS")' "./result-$phase.json"
  xcrun simctl terminate "$device" "$bundle"
done
