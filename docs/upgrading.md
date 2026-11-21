# Upgrading the database

This build uses database schema 34, board-operation protocol 47 and search
projection 16. The server does not upgrade a database at startup. If the schema
is older, the server stops and prints the scripts it needs.

Each script upgrades one schema version. Run them in order, with the service stopped.

## Before you start

1. Stop every process that uses the database.
2. Make a full backup of the database, its `-wal` and `-shm` files, and the upload folder.
 For Docker, use `scripts/container-backup.sh`.
3. Try the upgrade on a copy of the database first.
4. Keep the old code and the backup. Old code cannot read a new schema.
 Restore code and data together. Do not restore old data after the new
 service accepts writes.

## Run a script

Every script has a check mode and an apply mode. Use an absolute path.

```sh
bun scripts/upgrade-NAME.ts /absolute/path/to/milaboard.sqlite
bun scripts/upgrade-NAME.ts --apply /absolute/path/to/milaboard.sqlite
```

The check mode changes nothing. The apply mode runs in one transaction and
checks integrity before it commits. Run the scripts as the user that owns the
database, or fix the file owner afterward.

## Order of scripts

| From | To | Script | Guide |
| --- | --- | --- | --- |
| 7 | 8 | `upgrade-column-containers.ts` | [column-container-upgrade.md](upgrades/column-container-upgrade.md) |
| 8 | 9 | `upgrade-board-notifications.ts` | [board-notifications-upgrade.md](upgrades/board-notifications-upgrade.md) |
| 9 | 10 | `upgrade-quick-notes.ts` | [quick-notes-upgrade.md](upgrades/quick-notes-upgrade.md) |
| 10 | 11 | `upgrade-profile-photos.ts` | [profile-photos-upgrade.md](upgrades/profile-photos-upgrade.md) |
| 11 | 12 | `upgrade-synced-notes.ts` | [synced-notes-design.md](design/synced-notes-design.md) |
| 12 | 13 | `upgrade-document-types.ts` | |
| 13 | 14 | `upgrade-public-links.ts` | [public-links-design.md](design/public-links-design.md) |
| 14 | 15 | `upgrade-board-notification-preferences.ts` | [board-notification-preferences-upgrade.md](upgrades/board-notification-preferences-upgrade.md) |
| 15 | 16 | `upgrade-public-link-passwords.ts` | [public-link-password-upgrade.md](upgrades/public-link-password-upgrade.md) |
| 16 | 17 | `upgrade-color-search-documents.ts` | [color-search-documents-upgrade.md](upgrades/color-search-documents-upgrade.md) |
| 17 | 18 | `upgrade-label-catalog.ts` | [label-catalog-upgrade.md](upgrades/label-catalog-upgrade.md) |
| 18 | 19 | `upgrade-document-search-documents.ts` | |
| 19 | 20 | `upgrade-board-backgrounds.ts` | |
| 20 | 21 | `upgrade-draw-search-documents.ts` | |
| 21 | 22 | `upgrade-line-search-documents.ts` | |
| 22 | 23 | `upgrade-task-reminders.ts` | [task-reminders-upgrade.md](upgrades/task-reminders-upgrade.md) |
| 23 | 24 | `upgrade-mention-notifications.ts` | [mention-notifications-upgrade.md](upgrades/mention-notifications-upgrade.md) |
| 24 | 25 | `upgrade-board-editor-links.ts` | [editor-links-design.md](design/editor-links-design.md) |
| 25 | 26 | `upgrade-public-link-downloads.ts` | |
| 26 | 27 | `upgrade-password-resets.ts` | [password-reset.md](password-reset.md) |
| 27 | 28 | `upgrade-google-auth.ts` | [google-sign-in.md](google-sign-in.md) |
| 28 | 29 | `upgrade-apple-auth.ts` | [apple-sign-in.md](apple-sign-in.md) |
| 29 | 30 | `upgrade-task-assignment-notifications.ts` | [task-assignment-notifications.md](design/task-assignment-notifications.md) |
| 30 | 31 | `upgrade-board-templates.ts` | [board-templates-design.md](design/board-templates-design.md) |
| 31 | 32 | `upgrade-board-default-color-palettes.ts` | [board-color-palettes.md](board-color-palettes.md) |
| 32 | 33 | `upgrade-published-feedback.ts` | [published-feedback-setting.md](design/published-feedback-setting.md) |
| 33 | 34 | `upgrade-trash-purge-intents.ts` | [board-trash-design.md](design/board-trash-design.md) |

A database older than schema 7 has no supported upgrade path. For a new
installation, use a new empty database path. The server creates schema 34 directly.

## Docker wrappers

For a database in a Docker Compose deployment, schemas 26 to 34 have wrappers.
Each wrapper takes the maintenance lock, makes and checks a backup, stops the
app, runs the check and the upgrade in a one-off container, starts the app and
checks `/api/health`. On failure it leaves the app stopped and keeps the lock.

| From | Wrapper |
| --- | --- |
| 26 | `scripts/container-upgrade-password-resets.sh` |
| 27 | `scripts/container-upgrade-google-auth.sh` |
| 28 | `scripts/container-upgrade-apple-auth.sh` |
| 29 | `scripts/container-upgrade-task-assignment-notifications.sh` |
| 30 | `scripts/container-upgrade-board-templates.sh` |
| 31 | `scripts/container-upgrade-board-default-color-palettes.sh` |
| 32 | `scripts/container-upgrade-published-feedback.sh` |
| 33 | `scripts/container-upgrade-trash-purge-intents.sh` |

For schemas 7 to 25, run the scripts above with `bun` on the data folder while
the container is stopped. For example:

```sh
docker compose stop app
bun scripts/upgrade-board-editor-links.ts --apply "$PWD/data/milaboard.sqlite"
```

Do not start the app between steps. After the last step, set the owner of
`data/` to UID 1000 and start the app.

## Notes on specific versions

- Schema 24 to 26 add editor links and public-link download settings.
 Editor links start disabled. Download links show by default.
- Schema 27 to 29 add password resets, Google sign-in and Apple sign-in.
 Existing accounts are kept.
- Schema 30 to 34 add task-assignment notifications, board templates,
 board color palettes, the published feedback setting and Trash purge receipts.
- Search projection changes rebuild the search index at the next start.
 They need no script.
