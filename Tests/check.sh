#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
for file in Web/*.js; do node --check "$file"; done
node --test Tests/score.cjs
./build.sh
"build/Relay Studio.app/Contents/MacOS/Relay Studio" --check "$@"
