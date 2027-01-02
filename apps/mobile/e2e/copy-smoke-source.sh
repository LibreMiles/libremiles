#!/usr/bin/env bash
# Copy app sources without generated top-level projects or developer credentials.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
target="${1:?Use a fresh staging directory}"
# Anchor native exclusions to the source root. Expo local modules intentionally
# contain their own ios/ and android/ implementation directories.
rsync -a --exclude='/node_modules/' --exclude='/android/' --exclude='/ios/' --exclude='/.expo/' \
  --exclude='.env*' "${2:-$root}/" "$target/"
test -f "$target/modules/partner-session/ios/PartnerSession.podspec"
test -f "$target/modules/partner-session/android/build.gradle"
