#!/bin/zsh
# macOS launcher for the host. Guests open the printed URL in a browser.
set -eu
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v npm >/dev/null 2>&1; then
  echo "The host needs Node.js 22.12+ and npm. See HOSTING.md."
  exit 1
fi
if [[ ! -x node_modules/.bin/tsx || ! -x node_modules/.bin/vite ]]; then
  npm ci
fi
npm run build
echo "Press Control-C in this window to end the local server."
exec npm start -- --host 127.0.0.1 --open
