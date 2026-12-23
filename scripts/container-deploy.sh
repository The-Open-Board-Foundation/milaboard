#!/bin/bash -p
set -euo pipefail
export LC_ALL=C PATH=/usr/local/bin:/usr/bin:/bin
unset CDPATH
if (( $# )) || ! [[ ${SSH_ORIGINAL_COMMAND-} =~ ^deploy\ (sha256:[0-9a-f]{64})$ ]]; then
  printf 'Expected deploy and a lowercase SHA-256 digest.\n' >&2
  exit 2
fi
digest=${BASH_REMATCH[1]}
cd -P -- "$(dirname -- "$0")/.."
home=$(getent passwd "$(id -u)" | cut -d: -f6)
[[ -n "$home" ]]
exec /usr/bin/env -i HOME="$home" PATH="$PATH" LC_ALL=C \
  /bin/bash scripts/container-upgrade.sh --deploy "$digest" </dev/null
