# Container deployment

For automatic staging and manual production releases, see [Pull releases by digest](compose-releases.md).

This guide covers Docker Compose. The image uses `oven/bun:1` and runs
`bun src/backend/server.ts` as the unprivileged `bun` user (UID 1000). One
process serves the API and the built frontend on port 4000 inside the container.

The database and the uploads are in `./data`. Back up both together. SQLite uses
WAL mode, so a raw copy of a running database can miss committed data.

The image runs in production mode. Both servers listen on `0.0.0.0` inside
the container. The image stores the database at `/data/milaboard.sqlite`,
uploads at `/data/files`, and backups at `/backups`. Compose mounts the host
folders for these paths.

## Start

Create `.env` next to `compose.yaml`:

```dotenv
MILABOARD_PUBLIC_ORIGIN=https://milaboard.example.com
MILABOARD_ALLOW_REGISTRATION=false
```

`MILABOARD_PUBLIC_ORIGIN` must be an `https://` origin with no path. The server
rejects requests whose host does not match it. Registration starts disabled
unless you set `MILABOARD_ALLOW_REGISTRATION=true`. To turn on the [admin panel](admin-panel.md),
set `MILABOARD_ADMIN_PASSWORD` or create an admin account with
`scripts/container-create-admin.sh`. You can then add users and change the
registration mode there, without a restart.

Create the data folder, give it to UID 1000, then build and start:

```sh
mkdir -p data/files
sudo chown -R 1000:1000 data
docker compose up -d --build
```

### Ports

Compose publishes container port 4000 on the host. The defaults are:

| Setting | Default | Meaning |
| --- | --- | --- |
| `MILABOARD_HTTP_BIND_ADDRESS` | `127.0.0.1` | Host address for the published port. |
| `MILABOARD_HTTP_PORT` | `6452` | Host port. |

A reverse proxy on the same host can use `127.0.0.1:6452`. For a proxy on
another machine, set the bind address to a private address that the proxy can
reach, and limit the firewall to the proxy. Do not publish the port to the
public internet. The proxy must forward the original `Host` header and
WebSocket traffic.

### Admin port

Only the separate listener is enabled by default. To allow admin accounts to
open `/admin` on the app, set `MILABOARD_ADMIN_EMBEDDED=true` in `.env` and
recreate the app container. Leave `MILABOARD_ADMIN_URL` empty. A separate
panel address takes precedence and disables the app route.
Compose publishes the separate port on the host:

| Setting | Default | Meaning |
| --- | --- | --- |
| `MILABOARD_ADMIN_BIND_ADDRESS` | `127.0.0.1` | Host address for the admin port. |
| `MILABOARD_ADMIN_HTTP_PORT` | `6453` | Host port. |

Keep this port on `127.0.0.1` and use an SSH tunnel, or see
[admin-panel.md](admin-panel.md). Never route it through the public proxy.

### Other settings

Compose loads the optional `.env` file into the app container. Add settings
for the features you use.

| Setting | Meaning |
| --- | --- |
| `MILABOARD_SMTP_HOST`, `_PORT`, `_TLS`, `_USER`, `_PASSWORD`, `_FROM`, `_TLS_CA` | Email delivery. See [password-reset.md](password-reset.md). |
| `MILABOARD_GOOGLE_CLIENT_ID`, `_CLIENT_SECRET`, `_REDIRECT_URI` | Google sign-in. See [google-sign-in.md](google-sign-in.md). |
| `MILABOARD_APPLE_CLIENT_ID`, `_TEAM_ID`, `_KEY_ID`, `_PRIVATE_KEY_PATH`, `_REDIRECT_URI` | Apple sign-in. See [apple-sign-in.md](apple-sign-in.md). |
| `MILABOARD_INTEGRATION_SECRET` | Token encryption. See [github-integration.md](github-integration.md). |
| `MAX_FILE_BYTES`, `FILE_QUOTA_BYTES` | Upload limits. |

### Container limits

`compose.yaml` runs the container with a read-only root filesystem, a `/tmp`
tmpfs, no Linux capabilities, `no-new-privileges`, 512 MB of memory and 128
processes. The image health check calls `/api/health` with the host from
`MILABOARD_PUBLIC_ORIGIN`, or `localhost` if it is unset.
Check it with `docker compose ps`.

## Network rules

Compose puts the app on its default bridge network. Docker publishes
the port through the forward path, so host input rules alone may not cover it.
For a hardened deployment, restrict container traffic at the host firewall so
that:

- Only the reverse proxy and the host can reach the published app port.
- Outbound container connections are restricted to required services (such as
 SMTP, OAuth providers, or S3 backup storage) if you do not need general egress.

## Maintenance lock

The backup, restore, password-reset and upgrade scripts share one lock folder,
`.milaboard-maintenance.lock`. They cannot run at the same time. The lock does
not stop direct Compose commands. Do not run `docker compose start`, `stop`,
`up` or `down` while one of these scripts runs.

If a script stops without cleaning up, confirm that no maintenance script is
active. Then remove the lock:

```sh
python3 -c 'from pathlib import Path; d=Path(".milaboard-maintenance.lock"); m=d/"owner"; assert d.is_dir() and not d.is_symlink() and not m.is_symlink(); m.unlink(missing_ok=True); d.rmdir()'
```

## Backup

Run from the folder that has `compose.yaml`:

```sh
scripts/container-backup.sh
```

The script records the app state, stops the app, checks the container and its
data, writes a private compressed archive to `backups/`, and then returns the
app to its first state. If no app container existed, none exists afterward.
Each archive has a unique name. To store archives elsewhere, set
`MILABOARD_BACKUP_DIR` in the environment of the host script. The script
refuses a path inside `./data`.

The archives hold user data and uploads. Copy them to separate, protected
storage outside `./data`.

## Backups

The app makes its own backups. Set them up in the [admin panel](admin-panel.md),
on the Backups tab: turn them on, choose how often, and choose where. No
timer or script is needed. The app is not stopped, so users notice nothing.

Compose mounts `./backups` into the container as `/backups`. The folder must be
writable by UID 1000:

```sh
mkdir -p backups
sudo chown 1000:1000 backups
```

Without this, the Backups tab shows the exact command. On a production server
the schedule starts turned on: every day at 04:00 UTC, keeping the newest 14
copies. The first backup runs a minute after the app starts.

Each backup is a consistent copy of the database, the uploaded files and the
panel settings. The app checks the copy (integrity, foreign keys, and that each
upload file exists with the right size) and tests that the archive can be read.
It then removes old copies. A copy is a `.tar.gz` file with the name
`milaboard-DATE-ID.tar.gz`, the same format as `scripts/container-backup.sh`.
Restore uses that script, so the two ways to back up are interchangeable.

The copies are on the same disk as the data. A disk failure destroys both. Turn
on cloud upload to keep a copy somewhere else.

### Cloud upload

The app can also upload each backup to any S3-compatible service: Amazon S3,
Backblaze B2, Cloudflare R2, Wasabi or MinIO. Enter the endpoint, bucket, access
key ID and secret key in the panel, and press "Test connection". The test writes
a small file and removes it. The secret key is stored in `admin.sqlite`. It is
never shown again and never put into backups. Use a key that may only write to
that bucket.

The app removes old uploads too, and keeps the newest copies that you set. The
upload is not encrypted by the app. Turn on encryption at the storage service,
or choose a service you trust with your users' data.

Cloud upload needs DNS and HTTPS to the storage service. If you restrict
container egress at the host firewall, allow outbound access to the storage
endpoint. A failed upload keeps the local copy and is shown in the panel.

### Check a backup

Test a copy by starting the app on it:

```sh
scripts/container-verify-backup.sh [ARCHIVE]
```

Without an argument, the script checks the newest archive. It extracts the
archive to a scratch folder and runs the same checks as a restore: archive
paths, SQLite integrity, foreign keys and upload hashes. It then starts the app
on that copy in an isolated container, with no network and a read-only root,
and waits for a healthy answer. It does not touch `./data` or the running app.
It removes the scratch folder and the container afterward.

## Restore from the admin panel

The Backups tab has a "Restore" button for each saved copy. It asks you to type
`RESTORE`, and then it:

1. Stops normal requests, so nothing changes after the safety backup.
2. Makes a safety backup of the current state. If this fails, nothing changes.
3. Checks the chosen copy the same way a restore does: safe paths, SQLite
 integrity, foreign keys, the schema version, and the size and SHA-256 of every
 upload file. If any check fails, nothing changes.
4. Extracts the copy to a staging folder and restarts the app.
5. At the start, before the database opens, swaps the data in. If the swap
 fails, it puts the old data back and the app starts with it. The panel shows
 the result.

Everyone is signed out. The app is unavailable for about 10 seconds. The panel
keeps its own settings, codes, admin rights, backup settings and audit log, so
the restore does not change them. A copy must have the same database schema as
the running app. A copy from another schema needs the matching app version first
(see [upgrading.md](upgrading.md)).

The button needs a server that restarts by itself. The image sets
`MILABOARD_SUPERVISED=true`, and Compose sets the restart policy. Without supervision the panel
shows the command for the script instead. To restore a copy that is not in the
list, copy the file into `./backups` with its original name. To restore all
panel data too, for example on a new server, use the script below.

## Restore with the script

The script restores everything in an archive, including the panel data. Use it
on a new server, or when the app does not start. It replaces the database and
the uploads:

```sh
sudo scripts/container-restore.sh backups/milaboard-YYYYMMDDTHHMMSSZ-XXXXXX.tar.gz
```

Run it as root, or as UID 1000, so the restored files keep the container's owner.

Before it stops the app, the script checks the archive paths, SQLite integrity
and foreign keys, and the upload folder. If the database has an `attachments`
table, it also checks each file against its owner, key, size and SHA-256.

The script then starts the app and waits for a healthy response. If this fails,
it puts the previous data back and starts the app again. It keeps the previous
data in `data.restore.*` after a successful restore, and keeps failed data
there after a failure. Remove those folders only when you no longer need them.
If the app is not healthy after a rollback, the script keeps the lock. Fix the
problem and check `/api/health` before you remove the lock.

A backup from an older version can be a valid restore source. Use an app version
that supports the schema of the archive. Then run the upgrades in
[upgrading.md](upgrading.md) before you start a newer version.

## Upgrades

For a pinned release, follow the [pull release guide](compose-releases.md).
For a local build, see [upgrading.md](upgrading.md). Both scripts restart
the app and check its health after migration.

## Operator password reset

Run from the folder that has `compose.yaml`, in a protected terminal:

```sh
sudo scripts/container-reset-password.sh --email account@example.com
```

The script makes a backup, takes the maintenance lock, stops the app and runs
the reset in a one-off container. You enter the new password twice. It must
have 12 to 128 characters. The script reads it without echo.

The reset changes the password hash, deletes the sessions of that account and
clears its security lock in one transaction. The user must sign in again on all
devices. The script starts the app again after success, after failure and after
a catchable signal. It releases the lock only after the app starts.

Do not put a password in a command, an environment variable or a service file.

## Health check

`GET /api/health` returns `{"ok":true,...}`. Send the public host name in the
`Host` header, because the server checks it:

```sh
curl -H "Host: milaboard.example.com" http://127.0.0.1:6452/api/health
```
