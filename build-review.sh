#!/bin/bash
# Local preview only. Use its own bundle ID, data store, autosave and Keychain service.
set -euo pipefail
cd "$(dirname "$0")"
./build.sh
review="build/TEMPU Review.app"
ditto build/TEMPU.app "$review"
plist="$review/Contents/Info.plist"
plutil -replace CFBundleIdentifier -string ai.tempu.studio.review "$plist"
plutil -replace CFBundleName -string "TEMPU Review" "$plist"
plutil -insert CFBundleDisplayName -string "TEMPU Review" "$plist"
codesign --force --sign - "$review"
codesign --verify --deep --strict "$review"
