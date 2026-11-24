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

lock='./.milaboard-maintenance.lock'
lock_acquired=0
app_was_running=0
app_stop_attempted=0
owner_nonce=''
release_lock() {
  if [ "$lock_acquired" -ne 1 ]; then return 0; fi
  if [ -f "$lock/owner" ] && [ "$(cat "$lock/owner")" = "$owner_nonce" ]; then
    rm -f -- "$lock/owner"
  fi
  if rmdir "$lock"; then lock_acquired=0; return 0; fi
  printf 'The maintenance lock could not be removed. Check %s before another maintenance operation.\n' "$lock" >&2
  return 1
}
finish() {
  result=$?
  trap - EXIT INT TERM HUP
  if [ "$app_was_running" -eq 1 ] && [ "$app_stop_attempted" -eq 1 ]; then
    if ! docker compose start app >/dev/null; then
      printf 'Could not restart the app. The maintenance lock was kept at %s.\n' "$lock" >&2
      lock_acquired=0
      result=1
    fi
  fi
  if [ "$lock_acquired" -eq 1 ] && ! release_lock; then result=1; fi
  exit "$result"
}
trap 'exit 130' INT
trap 'exit 143' TERM HUP
trap finish EXIT

if [ -L "$lock" ] || ! mkdir -m 700 "$lock" 2>/dev/null; then
  printf 'A backup or restore may be active, or %s already exists. Check it before retrying.\n' "$lock" >&2
  exit 1
fi
lock_acquired=1
owner_nonce="$(python3 -c 'import secrets; print(secrets.token_hex(32))')"
printf '%s\n' "$owner_nonce" > "$lock/owner"
chmod 600 "$lock/owner"
if [ -n "$(docker compose ps --status running -q app)" ]; then app_was_running=1; fi
app_stop_attempted=1
docker compose stop app
MILABOARD_MAINTENANCE_OWNER="$owner_nonce" scripts/container-backup.sh --locked
docker compose run --rm --no-deps -i --entrypoint bun app \
  scripts/reset-password.ts --db /data/milaboard.sqlite --email "$email"
