# Upgrading the database

This build uses database schema 35, board-operation protocol 47 and search
projection 16. The server does not upgrade a database at startup. Upgrades
are supported from schema 7 through schema 35.

For a project with `.milaboard-channel`, follow the
[pull release guide](compose-releases.md). Run `scripts/container-deploy.sh`
with the app running. The helper stops the app and makes a backup when the
digest changes. The manual steps below apply to local builds.

## Before you start

1. Stop every process that uses the database.
2. Back up the database, its `-wal` and `-shm` files, and the upload folder.
   For Docker, use `scripts/container-backup.sh`.
3. Try the upgrade on a copy of the database first.
4. Keep the old code and the backup. Old code cannot read a new schema.
   Restore code and data together. Do not restore old data after the new
   service accepts writes.

## Run the upgrade

Use an absolute path and run as the user that owns the database.

```sh
bun scripts/upgrade-db.ts /absolute/path/to/milaboard.sqlite
bun scripts/upgrade-db.ts --apply /absolute/path/to/milaboard.sqlite
```

The first command prints the migration plan and checks the source database
without changing it. The second command applies each step in a separate
transaction and checks the result. To stop at an intermediate version, add
`--to VERSION` to either command. The server requires schema 35 to start.
If a step fails, that step rolls back. Earlier completed steps remain applied.

## Docker Compose

Run `scripts/container-upgrade.sh` from the directory that contains
`compose.yaml`. The wrapper takes the maintenance lock, stops the app, makes
and checks a backup, checks and applies the upgrade, restarts the app, and
checks `/api/health`. If the upgrade fails, the app stays stopped and the
maintenance lock remains in place for recovery.

Search projection changes rebuild the search index at the next start.
