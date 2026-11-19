#!/usr/bin/env bash
set -euo pipefail
umask 077

locked_mode=0
if [ "$#" -eq 1 ] && [ "$1" = '--locked' ]; then
  locked_mode=1
elif [ "$#" -ne 0 ]; then
  printf 'Usage: scripts/container-backup.sh [--locked]\n' >&2
  exit 2
fi

lock='./.milaboard-maintenance.lock'
lock_acquired=0
initial_app_state=''
initial_app_id=''
initial_app_lifecycle=''
app_lifecycle_snapshot_ready=0
app_stop_attempted=0
release_lock() {
  if [ "$lock_acquired" -eq 1 ]; then
    if rmdir "$lock" 2>/dev/null; then
      lock_acquired=0
    else
      printf 'Could not remove the maintenance lock at %s. Check it before another maintenance operation.\n' "$lock" >&2
      return 1
    fi
  fi
}
inspect_app_container() {
  local app_ids app_id_count candidate_id inspection app_started_at app_finished_at app_restart_count
  app_ids="$(docker compose ps --all -q app)" || return 1
  APP_CONTAINER_ID=''
  APP_CONTAINER_STATE='absent'
  APP_CONTAINER_LIFECYCLE=''
  app_id_count=0
  for candidate_id in $app_ids; do
    app_id_count=$((app_id_count + 1))
    APP_CONTAINER_ID="$candidate_id"
  done
  if [ "$app_id_count" -gt 1 ]; then
    printf 'Expected one app container or none, found %s. Check the Compose service before retrying.\n' "$app_id_count" >&2
    return 1
  fi
  if [ "$app_id_count" -eq 1 ]; then
    inspection="$(docker inspect --format '{{.State.Status}}|{{.State.StartedAt}}|{{.State.FinishedAt}}|{{.RestartCount}}' "$APP_CONTAINER_ID")" || return 1
    IFS='|' read -r APP_CONTAINER_STATE app_started_at app_finished_at app_restart_count <<< "$inspection"
    if [ -z "$APP_CONTAINER_STATE" ] || [ -z "$app_started_at" ] || [ -z "$app_finished_at" ] || [ -z "$app_restart_count" ]; then
      printf 'Could not read the app container lifecycle metadata.\n' >&2
      return 1
    fi
    APP_CONTAINER_LIFECYCLE="$app_started_at|$app_finished_at|$app_restart_count"
  fi
}
verify_lock_owner() {
  if [ -L "$lock" ] || [ ! -d "$lock" ] || [ -L "$lock/owner" ] || [ ! -f "$lock/owner" ]; then
    printf 'The locked backup no longer owns the active maintenance lock.\n' >&2
    return 1
  fi
  if [ "$(cat "$lock/owner")" != "$expected_owner" ]; then
    printf 'The locked backup no longer owns the active maintenance lock.\n' >&2
    return 1
  fi
  return 0
}
verify_app_state() {
  local expected_state="$1" check_lifecycle="${2:-1}"
  if ! inspect_app_container; then return 1; fi
  if [ "$APP_CONTAINER_ID" != "$initial_app_id" ]; then
    printf 'The app container changed during backup. Expected %s, found %s.\n' "${initial_app_id:-none}" "${APP_CONTAINER_ID:-none}" >&2
    return 1
  fi
  if [ "$app_lifecycle_snapshot_ready" -eq 1 ] && [ "$check_lifecycle" -eq 1 ] && [ "$APP_CONTAINER_LIFECYCLE" != "$initial_app_lifecycle" ]; then
    printf 'The app container lifecycle changed during backup.\n' >&2
    return 1
  fi
  case "$expected_state:$APP_CONTAINER_STATE" in
    running:running|stopped:created|stopped:exited|stopped:dead|absent:absent) return 0 ;;
    *)
      printf 'The app did not return to its original state. Expected %s, found %s.\n' "$expected_state" "$APP_CONTAINER_STATE" >&2
      return 1
      ;;
  esac
}
trap 'exit 130' INT
trap 'exit 143' TERM HUP
trap 'result=$?; trap - EXIT; trap "" INT TERM HUP; if ! release_lock; then result=1; fi; exit "$result"' EXIT
if [ "$locked_mode" -eq 1 ]; then
  expected_owner="${MILABOARD_MAINTENANCE_OWNER:-}"
  if ! [[ "$expected_owner" =~ ^[a-f0-9]{64}$ ]]; then
    printf 'The locked backup mode requires the current lock owner token.\n' >&2
    exit 1
  fi
  if ! verify_lock_owner; then exit 1; fi
  if ! inspect_app_container; then exit 1; fi
  initial_app_id="$APP_CONTAINER_ID"
  initial_app_lifecycle="$APP_CONTAINER_LIFECYCLE"
  case "$APP_CONTAINER_STATE" in
    created|exited|dead) initial_app_state='stopped' ;;
    absent) initial_app_state='absent' ;;
    *)
      printf 'The app must be stopped before a locked backup. Current container state: %s.\n' "$APP_CONTAINER_STATE" >&2
      exit 1
      ;;
  esac
  app_lifecycle_snapshot_ready=1
else
  if [ -L "$lock" ] || ! mkdir -m 700 "$lock" 2>/dev/null; then
    printf 'A backup or restore may be active, or %s already exists. Check it before retrying.\n' "$lock" >&2
    exit 1
  fi
  lock_acquired=1
  if ! inspect_app_container; then exit 1; fi
  initial_app_id="$APP_CONTAINER_ID"
  case "$APP_CONTAINER_STATE" in
      running) initial_app_state='running' ;;
      created|exited|dead) ;;
      absent) initial_app_state='absent' ;;
      *)
        printf 'Cannot back up while the app container is in state %s. Wait for a stable running or stopped state, then retry.\n' "$APP_CONTAINER_STATE" >&2
        exit 1
        ;;
  esac
  if [ "$APP_CONTAINER_STATE" = 'created' ] || [ "$APP_CONTAINER_STATE" = 'exited' ] || [ "$APP_CONTAINER_STATE" = 'dead' ]; then
    initial_app_state='stopped'
  fi
  if [ "$initial_app_state" = 'absent' ]; then app_lifecycle_snapshot_ready=1; fi
fi

backup_dir="${MILABOARD_BACKUP_DIR:-./backups}"
if ! python3 - "$backup_dir" <<'PY'
import os
import sys

data = os.path.realpath('./data')
backup_dir = os.path.realpath(sys.argv[1])
try:
    inside_data = os.path.commonpath((data, backup_dir)) == data
except ValueError:
    inside_data = False
if inside_data:
    print('Backup directory must be outside ./data.', file=sys.stderr)
    raise SystemExit(1)
PY
then
  exit 1
fi
timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$backup_dir"
chmod 700 "$backup_dir"
temporary=''
validation=''
cleanup_setup() {
  result=$?
  trap - EXIT
  trap '' INT TERM HUP
  if [ -n "$temporary" ]; then
    python3 -c 'import os,sys; os.path.exists(sys.argv[1]) and os.unlink(sys.argv[1])' "$temporary" || result=1
  fi
  if [ -n "$validation" ]; then
    python3 -c 'import shutil,sys; shutil.rmtree(sys.argv[1], ignore_errors=True)' "$validation" || result=1
  fi
  if ! release_lock; then result=1; fi
  exit "$result"
}
trap cleanup_setup EXIT
if [ ! -f ./data/milaboard.sqlite ] || [ ! -d ./data/files ]; then
  printf 'Expected database and upload files under ./data.\n' >&2
  exit 1
fi
temporary="$(mktemp "$backup_dir/.milaboard-${timestamp}.XXXXXX")"
validation="$(mktemp -d "$backup_dir/.verify-${timestamp}.XXXXXX")"
archive="${backup_dir%/}/milaboard-${timestamp}-$(basename "$temporary" | sed 's/.*\.//').tar.gz"
finish() {
  result=$?
  trap - EXIT
  trap '' INT TERM HUP
  if [ "$locked_mode" -eq 0 ] && [ "$app_stop_attempted" -eq 1 ]; then
    if [ "$initial_app_state" = 'running' ]; then
      if ! docker compose start app >/dev/null || ! verify_app_state running 0; then
        printf 'Could not restore the running app state after backup. The maintenance lock was kept. Start the app and confirm it is healthy before removing the lock.\n' >&2
        lock_acquired=0
        result=1
      fi
    elif [ "$initial_app_state" = 'stopped' ]; then
      if ! docker compose stop app >/dev/null || ! verify_app_state stopped 0; then
        printf 'Could not keep the app stopped after backup. The maintenance lock was kept. Stop the app and confirm its state before removing the lock.\n' >&2
        lock_acquired=0
        result=1
      fi
    fi
  fi
  if [ "$result" -ne 0 ]; then
    python3 -c 'import os,sys; os.path.exists(sys.argv[1]) and os.unlink(sys.argv[1])' "$temporary" || result=1
  fi
  python3 -c 'import shutil,sys; shutil.rmtree(sys.argv[1], ignore_errors=True)' "$validation" || result=1
  if ! release_lock; then result=1; fi
  exit "$result"
}
trap finish EXIT

if [ "$locked_mode" -eq 0 ]; then
  if [ "$initial_app_state" != 'absent' ]; then
    app_stop_attempted=1
    docker compose stop app
    if ! verify_app_state stopped 0; then exit 1; fi
    initial_app_lifecycle="$APP_CONTAINER_LIFECYCLE"
    app_lifecycle_snapshot_ready=1
  fi
fi
expected_archive_state='stopped'
if [ "$initial_app_state" = 'absent' ]; then expected_archive_state='absent'; fi
if [ "$locked_mode" -eq 1 ] && ! verify_lock_owner; then exit 1; fi
if ! verify_app_state "$expected_archive_state"; then exit 1; fi
tar -czf "$temporary" -C data .
python3 scripts/container-archive.py "$temporary" "$validation"
if [ "$locked_mode" -eq 1 ] && ! verify_lock_owner; then exit 1; fi
if ! verify_app_state "$expected_archive_state"; then exit 1; fi
ln "$temporary" "$archive"
# Give the archive to the owner of the backup folder, so the app can list, download and prune it.
if [ "$(id -u)" -eq 0 ]; then chown --reference="$backup_dir" -- "$archive"; fi
python3 -c 'import os,sys; os.unlink(sys.argv[1])' "$temporary"
printf 'Backup created: %s\n' "$archive"
