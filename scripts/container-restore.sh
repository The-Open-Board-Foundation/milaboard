#!/usr/bin/env bash
set -euo pipefail
APP_PORT=4000
umask 077

archive="${1:?Usage: scripts/container-restore.sh BACKUP.tar.gz}"
lock='./.milaboard-maintenance.lock'
lock_acquired=0
workspace=''
stage=''
previous=''
failed_data=''
stopped=0
previous_moved=0
new_installed=0
retain_lock=0
previous_data_existed=0

app_is_healthy() {
  for _ in $(seq 1 30); do
    if docker compose exec -T -e APP_PORT="$APP_PORT" app bun -e 'const origin = Bun.env.MILABOARD_PUBLIC_ORIGIN || "http://localhost"; const host = new URL(origin).host; const response = await fetch(`http://127.0.0.1:${Bun.env.APP_PORT}/api/health`, {headers:{host}}); process.exit(response.ok ? 0 : 1)' >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}

if [ "$(id -u)" -ne 0 ] && [ "$(id -u)" -ne 1000 ]; then
  printf 'Run restore as root or UID 1000 so the container can write to the restored data.\n' >&2
  exit 1
fi
on_exit() {
  result=$?
  trap - EXIT
  trap - INT TERM HUP
  if [ "$result" -ne 0 ] && [ "$stopped" -eq 1 ]; then
    safe_to_swap=1
    if [ "$new_installed" -eq 1 ]; then
      if docker compose stop app >/dev/null 2>&1; then
        if [ -e ./data ] || [ -L ./data ]; then
          if [ -e "$failed_data" ] || [ -L "$failed_data" ] || ! mv -T -- ./data "$failed_data"; then
            safe_to_swap=0
            retain_lock=1
            printf 'Could not keep failed restore data at %s. No data directories were moved during rollback.\n' "$failed_data" >&2
          else
            printf 'Failed restore data was kept at %s\n' "$failed_data" >&2
          fi
        fi
      else
        safe_to_swap=0
        retain_lock=1
        printf 'Could not stop the app. No data directories were moved during rollback. Stop the service, keep ./data and %s, then restore %s to ./data if needed.\n' "$previous" "$previous" >&2
      fi
    fi
    if [ "$safe_to_swap" -eq 1 ]; then
      if [ "$previous_moved" -eq 1 ]; then
        if [ -e ./data ] || [ -L ./data ] || ! mv -T -- "$previous" ./data; then
          safe_to_swap=0
          retain_lock=1
          printf 'Could not restore previous data from %s. Keep all paths for manual recovery.\n' "$previous" >&2
        else
          printf 'Previous data was restored.\n' >&2
        fi
      fi
      if [ "$safe_to_swap" -eq 1 ]; then
        if [ "$previous_moved" -eq 1 ]; then
          if ! docker compose up -d --force-recreate app >/dev/null; then
            printf 'Could not recreate the app with the previous data. Use docker compose up -d --force-recreate app.\n' >&2
            retain_lock=1
            result=1
          elif ! app_is_healthy; then
            printf 'Previous data was restored, but the app is not healthy. Check its configuration and logs, then start it and confirm /api/health before removing %s.\n' "$lock" >&2
            retain_lock=1
            result=1
          fi
        elif [ "$previous_data_existed" -eq 0 ]; then
          if [ "$new_installed" -eq 0 ] && ! docker compose stop app >/dev/null 2>&1; then
            printf 'No previous data existed, and the app could not be confirmed stopped. Keep %s and stop the app before choosing data to restore.\n' "$lock" >&2
          else
            printf 'No previous data existed. The app was left stopped. Keep %s until you choose data to restore.\n' "$lock" >&2
          fi
          retain_lock=1
          result=1
        elif ! docker compose start app >/dev/null; then
          printf 'Could not restart the app. Start it with: docker compose start app\n' >&2
          retain_lock=1
          result=1
        elif ! app_is_healthy; then
          printf 'The app did not return healthy after restart. Check its configuration and logs, then confirm /api/health before removing %s.\n' "$lock" >&2
          retain_lock=1
          result=1
        fi
      fi
    fi
  fi
  if [ "$result" -ne 0 ] && [ -n "$workspace" ]; then
    printf 'Restore workspace was kept at %s\n' "$workspace" >&2
  fi
  if [ "$lock_acquired" -eq 1 ] && [ "$retain_lock" -eq 0 ]; then
    rmdir "$lock" 2>/dev/null || true
  fi
  exit "$result"
}
trap 'exit 130' INT
trap 'exit 143' TERM HUP
trap on_exit EXIT

if [ -L "$lock" ] || ! mkdir -m 700 "$lock" 2>/dev/null; then
  printf 'A backup or restore may be active, or %s already exists. Check it before retrying.\n' "$lock" >&2
  exit 1
fi
lock_acquired=1
workspace="$(mktemp -d './data.restore.XXXXXXXX')"
stage="$workspace/stage"
previous="$workspace/previous"
failed_data="$workspace/failed"
mkdir -m 700 "$stage"

if [ -L ./data ] || { [ -e ./data ] && [ ! -d ./data ]; }; then
  printf './data must be a real directory, not a symlink or other file.\n' >&2
  exit 1
fi
if [ -e ./data ]; then
  previous_data_existed=1
fi

python3 scripts/container-archive.py "$archive" "$stage"
find "$stage" -type d -exec chmod 700 {} +
find "$stage" -type f -exec chmod 600 {} +
if [ "$(id -u)" -eq 0 ]; then
  chown -R 1000:1000 "$stage"
fi

stopped=1
docker compose stop app
if [ -e ./data ] || [ -L ./data ]; then
  if [ -L ./data ] || [ ! -d ./data ]; then
    printf './data changed and is no longer a real directory. Restore stopped before moving data.\n' >&2
    exit 1
  fi
  mv -T -- ./data "$previous"
  previous_moved=1
fi
mv -T -- "$stage" ./data
new_installed=1
docker compose up -d --force-recreate app >/dev/null

if ! app_is_healthy; then
  printf 'Restored app did not become healthy. Restoring the previous data.\n' >&2
  exit 1
fi

printf 'Restore completed and the app returned a successful HTTP response.\n'
if [ "$previous_moved" -eq 1 ]; then
  printf 'Previous data was kept at %s\n' "$previous"
fi
stopped=0
if rmdir "$lock" 2>/dev/null; then
  lock_acquired=0
else
  printf 'Restore completed, but the maintenance lock could not be removed. Check %s before another backup or restore.\n' "$lock" >&2
fi
