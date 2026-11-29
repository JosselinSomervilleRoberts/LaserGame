#!/bin/sh
set -eu

# Finder launches do not inherit the interactive shell PATH.
PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export PATH
task_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
task_url='http://127.0.0.1:8766/?source=real'

command -v node >/dev/null || { echo 'Install Node.js 22 or later, then run LaserGame again.'; exit 1; }
node -e 'if(Number(process.versions.node.split(".")[0])<22)process.exit(1)' || { echo 'LaserGame requires Node.js 22 or later.'; exit 1; }

console_ready() {
  curl --fail --silent --max-time 2 'http://127.0.0.1:8766/api/source' |
    node -e 'let text="";process.stdin.on("data",chunk=>text+=chunk);process.stdin.on("end",()=>{try{if(JSON.parse(text).preview!==true)process.exit(1)}catch{process.exit(1)}})'
}

if [ "${1:-}" = '--check' ]; then console_ready; exit; fi
if ! console_ready; then
  mkdir -p "$task_root/.build"
  nohup node "$task_root/scripts/preview.mjs" >"$task_root/.build/console.log" 2>&1 </dev/null &
  task_attempt=0
  until console_ready; do
    task_attempt=$((task_attempt + 1))
    if [ "$task_attempt" -ge 20 ]; then
      echo "LaserGame could not start. Check $task_root/.build/console.log; port 8766 may already be in use."
      exit 1
    fi
    sleep 0.25
  done
fi
if [ "${LASERGAME_OPEN_BROWSER:-1}" = 1 ]; then open "$task_url"; fi
