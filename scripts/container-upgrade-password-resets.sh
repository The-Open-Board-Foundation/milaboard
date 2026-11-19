#!/usr/bin/env bash
set -euo pipefail
APP_PORT=4000
umask 077

if [ "$#" -ne 0 ]; then
  printf 'Usage: scripts/container-upgrade-password-resets.sh\n' >&2
  exit 2
fi
if [ ! -f ./compose.yaml ] || [ ! -f ./scripts/container-backup.sh ]; then
  printf 'Run this command from the directory that contains compose.yaml.\n' >&2
  exit 2
fi

lock='./.milaboard-maintenance.lock'
lock_acquired=0
migration_started=0
owner_nonce=''
release_owned_lock() {
  if [ "$lock_acquired" -ne 1 ]; then return 0; fi
  if [ -L "$lock/owner" ]; then
    printf 'The maintenance lock owner marker is a symbolic link. Keep %s for inspection.\n' "$lock" >&2
    return 1
  fi
  if [ -f "$lock/owner" ]; then
    marker_owner="$(cat "$lock/owner")"
    if [ "$marker_owner" != "$owner_nonce" ]; then
      printf 'The maintenance lock owner changed. Keep %s for inspection.\n' "$lock" >&2
      return 1
    fi
    python3 -c 'import os,sys; os.unlink(sys.argv[1])' "$lock/owner"
  fi
  if rmdir "$lock"; then
    lock_acquired=0
    return 0
  fi
  printf 'The maintenance lock could not be removed. Check %s before another maintenance operation.\n' "$lock" >&2
  return 1
}
on_exit() {
  result=$?
  trap - EXIT INT TERM HUP
  if [ "$result" -ne 0 ] && [ "$migration_started" -eq 1 ]; then
    if ! docker compose stop app >/dev/null; then
      printf 'Could not confirm that the app is stopped. Keep the maintenance lock at %s and check the app before continuing.\n' "$lock" >&2
    fi
    printf 'Schema upgrade did not complete cleanly. The app was left stopped and the maintenance lock was kept at %s. Check PRAGMA user_version and the app logs. Start only an image compatible with that schema version, or restore the verified backup. Keep the lock until recovery is complete.\n' "$lock" >&2
    lock_acquired=0
    exit "$result"
  fi
  if [ "$lock_acquired" -eq 1 ]; then
    if ! release_owned_lock; then
      result=1
    fi
  fi
  exit "$result"
}

if [ -L "$lock" ] || ! mkdir -m 700 "$lock" 2>/dev/null; then
  printf 'A backup, restore, password reset, or upgrade may be active, or %s already exists. Check it before retrying.\n' "$lock" >&2
  exit 1
fi
lock_acquired=1
trap on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP
owner_nonce="$(python3 -c 'import secrets; print(secrets.token_hex(32))')"
printf '%s\n' "$owner_nonce" > "$lock/owner"
chmod 600 "$lock/owner"

docker compose build app
migration_started=1
docker compose stop app
MILABOARD_MAINTENANCE_OWNER="$owner_nonce" scripts/container-backup.sh --locked
docker compose run --rm --no-deps app bun scripts/upgrade-password-resets.ts /data/milaboard.sqlite
docker compose run --rm --no-deps app bun scripts/upgrade-password-resets.ts --apply /data/milaboard.sqlite
docker compose run --rm --no-deps app bun scripts/upgrade-google-auth.ts /data/milaboard.sqlite
docker compose run --rm --no-deps app bun scripts/upgrade-google-auth.ts --apply /data/milaboard.sqlite
docker compose run --rm --no-deps app bun scripts/upgrade-apple-auth.ts /data/milaboard.sqlite
docker compose run --rm --no-deps app bun scripts/upgrade-apple-auth.ts --apply /data/milaboard.sqlite
docker compose up -d --force-recreate app

healthy=0
for _ in $(seq 1 30); do
  if docker compose exec -T -e APP_PORT="$APP_PORT" app bun -e 'const origin = Bun.env.MILABOARD_PUBLIC_ORIGIN || "http://localhost"; const host = new URL(origin).host; const response = await fetch(`http://127.0.0.1:${Bun.env.APP_PORT}/api/health`, {headers:{host}}); process.exit(response.ok ? 0 : 1)' >/dev/null 2>&1; then
    healthy=1
    break
  fi
  sleep 1
done
if [ "$healthy" -ne 1 ]; then
  printf 'The upgraded app did not become healthy. It will be stopped and the maintenance lock kept.\n' >&2
  exit 1
fi

trap '' INT TERM HUP
if release_owned_lock; then
  migration_started=0
  trap - EXIT INT TERM HUP
else
  trap - INT TERM HUP
  exit 1
fi
printf 'Database schema 26 to 29 upgrade completed and the app is healthy.\n'
