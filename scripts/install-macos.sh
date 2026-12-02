#!/bin/sh
set -eu
task_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
task_destination=${1:-"$HOME/Applications/LaserGame.app"}
case "$task_destination" in */LaserGame.app) ;; *) echo 'Destination must end with /LaserGame.app'; exit 1 ;; esac
task_current=false
if [ -L "$task_destination" ] && [ "$(readlink "$task_destination")" = "$task_root/.build/LaserGame.app" ]; then
  task_current=true
elif [ -e "$task_destination" ] || [ -L "$task_destination" ]; then
  task_identity=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$task_destination/Contents/Info.plist" 2>/dev/null || true)
  [ "$task_identity" = 'com.lasergame.console.macos' ] || { echo 'Unknown app at destination; refusing to replace it'; exit 1; }
  task_previous="${task_destination%.app}-previous-$(date +%Y%m%d-%H%M%S).app"
  mv "$task_destination" "$task_previous"
  echo "Previous app preserved: $task_previous"
fi
sh "$task_root/scripts/build-macos.sh"
mkdir -p "$(dirname -- "$task_destination")"
# This local development app already depends on this checkout for its backend.
# Link the signed build so app/backend updates stay together without duplicate
# bundles or signing metadata copies. No private credentials enter the bundle.
if [ "$task_current" = false ]; then
  ln -s "$task_root/.build/LaserGame.app" "$task_destination"
fi
codesign --verify --deep --strict "$task_destination"
test -x "$task_destination/Contents/MacOS/LaserGame"
task_shortcut="$HOME/Desktop/LaserGame.app"
if [ ! -e "$task_shortcut" ] && [ ! -L "$task_shortcut" ]; then
  ln -s "$task_destination" "$task_shortcut"
fi
echo "Installed local app: $task_destination (keep this checkout at $task_root)"
