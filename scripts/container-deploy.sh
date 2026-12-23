#!/bin/bash -p
set -euo pipefail
export LC_ALL=C PATH=/usr/local/bin:/usr/bin:/bin
unset CDPATH
if (( $# )); then
  printf 'Usage: scripts/container-deploy.sh\n' >&2
  exit 2
fi
cd -P -- "$(dirname -- "$0")/.."
home=$(getent passwd "$(id -u)" | cut -d: -f6)
[[ -n "$home" ]]
exec /usr/bin/env -i HOME="$home" PATH="$PATH" LC_ALL=C \
  /bin/bash scripts/container-upgrade.sh --pull </dev/null
