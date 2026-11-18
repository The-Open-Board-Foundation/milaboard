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

# The backup command takes the maintenance lock and releases it when finished.
scripts/container-backup.sh

lock='./.milaboard-maintenance.lock'
lock_acquired=0
app_may_be_stopped=0
finish() {
  result=$?
  trap - EXIT INT TERM HUP
  if [ "$app_may_be_stopped" -eq 1 ]; then
    if docker compose start app >/dev/null; then
      app_may_be_stopped=0
    else
      printf 'Could not restart the app. The maintenance lock was kept at %s. Start the app, then remove that lock directory before another maintenance operation.\n' "$lock" >&2
      lock_acquired=0
      result=1
    fi
  fi
  if [ "$lock_acquired" -eq 1 ]; then
    if rmdir "$lock" 2>/dev/null; then
      lock_acquired=0
    else
      printf 'The maintenance lock could not be removed. Check %s before another maintenance operation.\n' "$lock" >&2
      result=1
    fi
  fi
  exit "$result"
}

if [ -L "$lock" ] || ! mkdir -m 700 "$lock" 2>/dev/null; then
  printf 'A backup or restore may be active, or %s already exists. Check it before retrying.\n' "$lock" >&2
  exit 1
fi
lock_acquired=1
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

app_may_be_stopped=1
docker compose stop app
docker compose run --rm --no-deps -i --entrypoint bun app \
  scripts/reset-password.ts --db /data/milaboard.sqlite --email "$email"
