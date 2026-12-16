#!/bin/zsh
set -e
bundled="/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex"
if [[ -x "$bundled" ]]; then
  exec "$bundled" login
fi
exec codex login
