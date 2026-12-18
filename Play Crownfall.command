#!/bin/zsh
# macOS local launcher. The LAN shortcut invokes the same build with --lan.
set -eu
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
bind_address=127.0.0.1
if [[ "${1:-}" == "--lan" ]]; then
  bind_address=0.0.0.0
  export PORT="${PORT:-3001}"
  echo "Hosting on all network interfaces. Share your LAN address only with trusted players."
fi
url="http://127.0.0.1:${PORT:-3000}"
if curl --fail --silent --max-time 2 "$url/" | grep -q '<title>Crownfall · War of the Four Houses</title>'; then
  open "$url"
  exit 0
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "The host needs Node.js 22.12+ and npm. See HOSTING.md."
  exit 1
fi
if [[ ! -x node_modules/.bin/tsx || ! -x node_modules/.bin/vite ]]; then
  npm ci
fi
npm run build
echo "Press Control-C in this window to end the local server."
exec npm start -- --host "$bind_address" --open
