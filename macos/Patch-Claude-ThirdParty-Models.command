#!/bin/zsh
set -euo pipefail

SCRIPT_DIR=${0:A:h}

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is required. Install Node.js, then run this launcher again."
  read -r "?Press Return to close..."
  exit 1
fi

node "$SCRIPT_DIR/claude-tweak-models.mjs" install

echo
echo "Managed Claude app is ready in ~/Applications/Claude Tweak Models.app"
echo "Your original /Applications/Claude.app was not modified."
read -r "?Press Return to close..."

