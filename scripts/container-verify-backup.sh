#!/usr/bin/env bash
# Checks that a backup archive can be restored and started. It does not touch ./data
# or the running app. Usage: scripts/container-verify-backup.sh [ARCHIVE]
# Without an argument it checks the newest archive in the backup folder.
set -euo pipefail
APP_PORT=4000
umask 077

if [ ! -f ./compose.yaml ] || [ ! -f ./scripts/container-archive.py ]; then
  printf 'Run this command from the directory that contains compose.yaml.\n' >&2
  exit 2
fi
backup_dir="${MILABOARD_BACKUP_DIR:-./backups}"
archive="${1:-}"
if [ -z "$archive" ]; then
  archive="$(find "$backup_dir" -maxdepth 1 -type f -name 'milaboard-*.tar.gz' | sort | tail -n 1)"
fi
if [ -z "$archive" ] || [ -L "$archive" ] || [ ! -f "$archive" ]; then
  printf 'No backup archive found to check.\n' >&2
  exit 2
fi
image="$(docker compose config --images | head -n 1)"
if [ -z "$image" ] || ! docker image inspect "$image" >/dev/null 2>&1; then
  printf 'The app image is not built. Run docker compose build first.\n' >&2
  exit 1
fi

workspace="$(mktemp -d "$backup_dir/.verify-restore.XXXXXX")"
name="milaboard-verify-$$"
cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  rm -rf -- "$workspace"
}
trap cleanup EXIT

# 1. Same checks as a real restore: safe paths, SQLite integrity, foreign keys, upload hashes.
python3 scripts/container-archive.py "$archive" "$workspace"
find "$workspace" -type d -exec chmod 700 {} +
find "$workspace" -type f -exec chmod 600 {} +
if [ "$(id -u)" -eq 0 ]; then chown -R 1000:1000 "$workspace"; fi

# 2. Start the app on the restored copy. No network, read-only root, no capabilities.
docker run -d --name "$name" --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges:true --memory 512m --pids-limit 128 --tmpfs /tmp \
  -v "$(cd "$workspace" && pwd):/data" \
  -e NODE_ENV=production -e MILABOARD_HOST=0.0.0.0 \
  -e MILABOARD_DATABASE_PATH=/data/milaboard.sqlite -e MILABOARD_FILE_STORAGE_PATH=/data/files \
  -e MILABOARD_PUBLIC_ORIGIN=https://verify.invalid "$image" >/dev/null

# 3. Wait for a healthy answer.
for _ in $(seq 1 30); do
  if docker exec -e APP_PORT="$APP_PORT" "$name" bun -e '
    const r = await fetch(`http://127.0.0.1:${Bun.env.APP_PORT}/api/health`, { headers: { host: "verify.invalid" } });
    process.exit(r.ok ? 0 : 1);' >/dev/null 2>&1; then
    printf 'Backup %s restored and started. It is usable.\n' "$archive"
    exit 0
  fi
  sleep 1
done
printf 'The app did not become healthy on the restored copy of %s.\n' "$archive" >&2
docker logs "$name" 2>&1 | tail -n 10 >&2 || true
exit 1
