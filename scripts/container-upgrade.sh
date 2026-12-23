#!/usr/bin/env bash
set -euo pipefail
APP_PORT=4000
umask 077

tag=''
repository=ghcr.io/the-open-board-foundation/milaboard
if [[ $# == 1 && $1 == --pull ]]; then
  if [[ ! -f .milaboard-channel || -L .milaboard-channel ]]; then
    printf 'Create a local .milaboard-channel file first.\n' >&2
    exit 2
  fi
  case "$(cat .milaboard-channel)" in
    staging) tag=staging ;;
    production) tag=latest ;;
    *) printf 'Expected staging or production in .milaboard-channel.\n' >&2; exit 2 ;;
  esac
elif [ "$#" -ne 0 ]; then
  printf 'Usage: scripts/container-upgrade.sh\n' >&2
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
  if rmdir "$lock"; then lock_acquired=0; return 0; fi
  printf 'The maintenance lock could not be removed. Check %s before another maintenance operation.\n' "$lock" >&2
  return 1
}
on_exit() {
  result=$?
  trap - EXIT INT TERM HUP
  if [ "$result" -ne 0 ] && [ "$migration_started" -eq 1 ]; then
    if ! docker compose stop app >/dev/null; then
      printf 'Could not confirm that the app is stopped. Keep %s and check the app before continuing.\n' "$lock" >&2
    fi
    printf 'Schema upgrade did not complete cleanly. The app was left stopped and the maintenance lock was kept at %s. Check PRAGMA user_version and the app logs. Start only an image compatible with that schema version, or restore the verified backup. Keep the lock until recovery is complete.\n' "$lock" >&2
    lock_acquired=0
    exit "$result"
  fi
  if [ "$lock_acquired" -eq 1 ] && ! release_owned_lock; then result=1; fi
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

release_override() {
  printf '# Managed by scripts/container-deploy.sh\nservices:\n  app:\n    build: !reset null\n    image: %s\n' "$1"
}

run_options=()
up_options=()
if [[ -n "$tag" ]]; then
  # Only manage a standard installation with an existing app and data.
  export COMPOSE_FILE=compose.yaml
  if [[ ! -f .env || ! -f data/milaboard.sqlite || ! -d data/files || ! -d backups ]]; then
    printf 'Expected .env, data/milaboard.sqlite, data/files and backups in %s.\n' "$PWD" >&2
    exit 1
  fi
  for path in .env data data/milaboard.sqlite data/files backups; do
    if [[ -L "$path" ]]; then
      printf 'Refusing a symbolic link at %s.\n' "$path" >&2
      exit 1
    fi
  done
  current=$(docker compose ps --all -q app)
  if [[ -z "$current" || "$current" == *$'\n'* || $(docker inspect -f '{{.State.Status}}' "$current") != running ]]; then
    printf 'Expected one running app in %s.\n' "$PWD" >&2
    exit 1
  fi
  # The backup and migration scripts use fixed paths. Check the running
  # container and the next Compose environment before stopping the app.
  check_storage_paths() {
    python3 -c '
import json, sys
env = json.load(sys.stdin)
if isinstance(env, list):
    app = env[0]
    mounts = sorted((m["Type"], m["Source"], m["Destination"]) for m in app["Mounts"] if m["Type"] != "tmpfs")
    env = dict(item.split("=", 1) for item in app["Config"]["Env"] if "=" in item)
else:
    app = env["services"]["app"]
    mounts = sorted((m["type"], m["source"], m["target"]) for m in app["volumes"])
    env = app.get("environment", {})
if mounts != [("bind", sys.argv[1] + p, p) for p in ("/backups", "/data")]:
    sys.exit("Expected local data and backups bind mounts.")
for key, path in {
    "MILABOARD_DATABASE_PATH": "/data/milaboard.sqlite",
    "MILABOARD_ADMIN_DATABASE_PATH": "/data/admin.sqlite",
    "MILABOARD_INTEGRATIONS_DATABASE_PATH": "/data/integrations.sqlite",
    "MILABOARD_FILE_STORAGE_PATH": "/data/files",
    "MILABOARD_BACKUP_DIR": "/backups",
}.items():
    if env.get(key, path) != path:
        sys.exit(f"Deployment requires {key}={path}.")
' "$PWD"
  }
  docker inspect "$current" | check_storage_paths
  docker compose config --format json | check_storage_paths
  override=compose.override.yaml
  project_dir=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$current")
  files=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' "$current")
  if [[ "$project_dir" != "$PWD" || ( "$files" != "$PWD/compose.yaml" && "$files" != "$PWD/compose.yaml,$PWD/$override" ) ]]; then
    printf 'The running app does not use the expected Compose project in %s.\n' "$PWD" >&2
    exit 1
  fi
  if [[ -L "$override" || ( -e "$override" && ! -f "$override" ) ]] ||
     [[ -e compose.override.yml || -e docker-compose.override.yml || -e docker-compose.override.yaml ]]; then
    printf 'Check existing Compose overrides before deployment.\n' >&2
    exit 1
  fi
  previous=''
  if [[ -f "$override" ]]; then
    previous=$(docker compose -f compose.yaml -f "$override" config --images)
    if ! [[ "$previous" =~ ^ghcr\.io/the-open-board-foundation/milaboard@sha256:[0-9a-f]{64}$ ]] ||
       ! release_override "$previous" | cmp -s - "$override"; then
      printf 'Refusing to replace a custom Compose override.\n' >&2
      exit 1
    fi
  fi
  digest=$(docker buildx imagetools inspect "$repository:$tag" --format '{{.Manifest.Digest}}')
  if ! [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]; then
    printf 'Cannot resolve the release digest for %s.\n' "$tag" >&2
    exit 1
  fi
  image="$repository@$digest"
  printf 'Project directory %s, tag %s, target %s\n' "$PWD" "$tag" "$image"
  if [[ "$previous" == "$image" && $(docker inspect -f '{{.Config.Image}}' "$current") == "$image" ]]; then
    [[ $(docker inspect -f '{{.State.Health.Status}}' "$current") == healthy ]] || {
      printf 'The pinned app is unhealthy. Check the app logs.\n' >&2
      exit 1
    }
    printf 'Already healthy at %s\n' "$image"
    exit 0
  fi
  resolved=$(release_override "$image" | docker compose -f compose.yaml -f - config --images)
  [[ "$resolved" == "$image" ]]
  docker pull "$image"
  docker image inspect -f '{{range .RepoDigests}}{{println .}}{{end}}' "$image" | grep -Fx -- "$image"
  image_id=$(docker image inspect -f '{{.Id}}' "$image")
  run_options=(-T --pull never)
  up_options=(--no-build --pull never --wait --wait-timeout 120)
else
  if [[ -e .milaboard-channel || -L .milaboard-channel ]]; then
    printf 'This project uses a release channel. Run scripts/container-deploy.sh instead.\n' >&2
    exit 2
  fi
  docker compose build app
fi
migration_started=1
docker compose stop app
MILABOARD_MAINTENANCE_OWNER="$owner_nonce" scripts/container-backup.sh --locked
if [[ -n "$tag" ]]; then
  # Persist the new pin before any schema change. Never revert it on failure.
  release_override "$image" > "$lock/candidate.yaml"
  if [[ -n "$previous" ]]; then
    [[ -f "$override" && ! -L "$override" ]]
    release_override "$previous" | cmp -s - "$override"
    mv -T "$lock/candidate.yaml" "$override"
  else
    ln -T "$lock/candidate.yaml" "$override"
    unlink "$lock/candidate.yaml"
  fi
  export COMPOSE_FILE=compose.yaml:compose.override.yaml
  [[ $(docker compose config --images) == "$image" ]]
fi
docker compose run --rm --no-deps "${run_options[@]}" app bun scripts/upgrade-db.ts /data/milaboard.sqlite
docker compose run --rm --no-deps "${run_options[@]}" app bun scripts/upgrade-db.ts --apply /data/milaboard.sqlite
docker compose up -d --force-recreate "${up_options[@]}" app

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

if [[ -n "$tag" ]]; then
  current=$(docker compose ps -q app)
  actual=$(docker inspect -f '{{.Config.Image}} {{.Image}} {{.State.Running}} {{.State.Health.Status}}' "$current")
  [[ "$actual" == "$image $image_id true healthy" ]]
  printf 'Running healthy at %s\n' "$image"
fi

trap '' INT TERM HUP
if release_owned_lock; then
  migration_started=0
  trap - EXIT INT TERM HUP
else
  trap - INT TERM HUP
  exit 1
fi
printf 'Database schema upgrade completed and the app is healthy.\n'
