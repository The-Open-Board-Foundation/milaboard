#!/usr/bin/env bash
set -euo pipefail
umask 077

if [ "$#" -ne 2 ] || [ "$1" != '--email' ]; then
  printf 'Usage: sudo scripts/container-reset-password.sh --email ADDRESS\n' >&2
  exit 2
fi
email="$2"
if [ -z "$email" ] || [ "${#email}" -gt 254 ] || [[ "$email" == -* || "$email" == *[[:space:]]* || "$email" != *@*.* ]]; then
  printf 'Email address is invalid.\n' >&2
  exit 2
fi
if [ ! -f ./compose.yaml ] || [ ! -f ./scripts/container-backup.sh ]; then
  printf 'Run this command from the directory that contains compose.yaml.\n' >&2
  exit 2
fi

source ./scripts/container-account-maintenance.sh
docker compose run --rm --no-deps -i --entrypoint bun app \
  scripts/reset-password.ts --db /data/milaboard.sqlite --email "$email"
