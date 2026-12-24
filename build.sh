#!/bin/zsh
# Builds "Orrelis.app". Usage: ./build.sh [output folder] [extra swiftc flags, e.g. -D SELFTEST]
set -e
version=1.1
cd "${0:A:h}"
out="${1:-$PWD/dist}"; shift 2>/dev/null || true
app="$out/Orrelis.app"
work="$(mktemp -d)"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/backend"

swiftc -O -swift-version 5 -target arm64-apple-macos13 "$@" -o "$app/Contents/MacOS/Orrelis" Sources/*.swift
cp backend/scan.py backend/info.py "$app/Contents/Resources/backend/"
cp profiles.default.json "$app/Contents/Resources/"
cp -R web "$app/Contents/Resources/"
mkdir -p "$app/Contents/Resources/remote"
cp remote/{remote.py,link.py,lock.py,index.html} backend/scan.py "$app/Contents/Resources/remote/"
swift tools/icon.swift "$work/icon.iconset"
iconutil -c icns -o "$app/Contents/Resources/icon.icns" "$work/icon.iconset"

cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Orrelis</string>
  <key>CFBundleIdentifier</key><string>io.github.tylercwn.orrelis</string>
  <key>CFBundleExecutable</key><string>Orrelis</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsArbitraryLoadsInWebContent</key><true/><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>NSLocalNetworkUsageDescription</key><string>To open links to devices on your home network.</string>
  <key>NSAppleEventsUsageDescription</key><string>So you can open chats and run your shortcuts in iTerm, and jump to the Chrome tab a chat is using.</string>
  <key>NSDocumentsFolderUsageDescription</key><string>To open your chats in the folders where you started them.</string>
  <key>NSDesktopFolderUsageDescription</key><string>To open your chats in the folders where you started them.</string>
  <key>NSDownloadsFolderUsageDescription</key><string>To open your chats in the folders where you started them.</string>
</dict></plist>
PLIST
codesign --force --sign - "$app" 2>/dev/null
rm -r "$work"
echo "Built $app"
