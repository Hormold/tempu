#!/bin/zsh
set -e
if [[ -x "$HOME/.local/bin/claude" ]]; then
  exec "$HOME/.local/bin/claude" auth login
fi
exec claude auth login
