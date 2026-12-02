#!/bin/sh
set -eu
task_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
task_bundle="$task_root/.build/LaserGame.app"
task_node=$(command -v node || true)
[ -n "$task_node" ] || { echo 'Install Node.js 22+ first'; exit 1; }
node -e 'if(Number(process.versions.node.split(".")[0])<22)process.exit(1)'
command -v swiftc >/dev/null || { echo 'Install Xcode Command Line Tools first'; exit 1; }
mkdir -p "$task_bundle/Contents/MacOS" "$task_bundle/Contents/Resources"
swiftc -O -parse-as-library -target "$(uname -m)-apple-macosx13.0" -framework AppKit -framework WebKit \
  "$task_root/macos/main.swift" -o "$task_bundle/Contents/MacOS/LaserGame"
cp "$task_root/macos/Info.plist" "$task_bundle/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :LaserGameProjectRoot $task_root" "$task_bundle/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :LaserGameNodePath $task_node" "$task_bundle/Contents/Info.plist"
swift "$task_root/macos/make-icon.swift" "$task_root/.build/LaserGame.iconset"
iconutil -c icns "$task_root/.build/LaserGame.iconset" -o "$task_bundle/Contents/Resources/LaserGame.icns"
codesign --force --sign - "$task_bundle"
codesign --verify --deep --strict "$task_bundle"
echo "$task_bundle"
