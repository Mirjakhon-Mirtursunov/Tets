#!/bin/zsh
# On a trusted network, share the address printed by this server with friends.
set -eu
cd "$(dirname "$0")"
exec /bin/zsh "./Play Crownfall.command" --lan
