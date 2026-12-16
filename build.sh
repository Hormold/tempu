#!/bin/bash
set -eu
cd "$(dirname "$0")"
app="build/Relay Studio.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/Web"
swiftc -target "$(uname -m)-apple-macosx14.0" -O -swift-version 5 Studio/*.swift -o "$app/Contents/MacOS/Relay Studio"
cp Web/* "$app/Contents/Resources/Web/"
cp Studio/*.command separate.py listen.py "$app/Contents/Resources/"
cp Info.plist "$app/Contents/"
swift icon.swift
iconutil -c icns build/Relay.iconset -o "$app/Contents/Resources/Relay.icns"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
