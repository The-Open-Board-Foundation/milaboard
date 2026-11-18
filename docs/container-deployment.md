# Container deployment

This guide covers Docker Compose. The image uses `oven/bun:1` and runs
`bun src/backend/server.ts` as the unprivileged `bun` user (UID 1000). One
process serves the API and the built frontend on port 4000 inside the container.

The database and the uploads are in `./data`. Back up both together. SQLite uses
WAL mode, so a raw copy of a running database can miss committed data.

## Start

Create `.env` next to `compose.yaml`:

```dotenv
MILABOARD_PUBLIC_ORIGIN=https://milaboard.example.com
MILABOARD_ALLOW_REGISTRATION=false
```

`MILABOARD_PUBLIC_ORIGIN` must be an `https://` origin with no path. The server
rejects requests whose host does not match it. Set
`MILABOARD_ALLOW_REGISTRATION=true` only while you create the first account.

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

### Other settings

Compose passes these settings from `.env` to the app. All are optional.

| Setting | Meaning |
| --- | --- |
| `MILABOARD_SMTP_HOST`, `_PORT`, `_TLS`, `_USER`, `_PASSWORD`, `_FROM`, `_TLS_CA` | Email delivery. See [password-reset.md](password-reset.md). |
| `MILABOARD_GOOGLE_CLIENT_ID`, `_CLIENT_SECRET`, `_REDIRECT_URI` | Google sign-in. See [google-sign-in.md](google-sign-in.md). |
| `MILABOARD_APPLE_CLIENT_ID`, `_TEAM_ID`, `_KEY_ID`, `_PRIVATE_KEY_PATH`, `_REDIRECT_URI` | Apple sign-in. See [apple-sign-in.md](apple-sign-in.md). |
| `MAX_FILE_BYTES`, `FILE_QUOTA_BYTES` | Upload limits. Add them to the `environment` list in `compose.yaml` to change the defaults. |

### Container limits

`compose.yaml` runs the container with a read-only root filesystem, a `/tmp`
tmpfs, no Linux capabilities, `no-new-privileges`, 512 MB of memory and 128
processes. The health check calls `/api/health` with the correct `Host` header.
Check it with `docker compose ps`.

## Network rules

Compose puts the app on a bridge network named `milaboard0`. Docker publishes
the port through the forward path, so host input rules do not cover it.
`deploy/milaboard-egress.nft` adds two restrictions:

- The container cannot start new outbound connections. This includes DNS. It
 keeps the link-preview feature away from local network services. Features
 that need outbound access, such as email and Google or Apple sign-in, do not
 work until you add a reviewed exception.
- Only the reverse proxy and the host can start connections to the container.

Edit the addresses in `deploy/milaboard-egress.nft` and
`deploy/milaboard-input.nft` to match your proxy and host. The input file also
keeps SSH open for one address, so check it before you load it. Then install
the rules:

```sh
sudo mkdir -p /etc/milaboard
sudo cp deploy/milaboard-egress.nft deploy/milaboard-input.nft /etc/milaboard/
sudo cp deploy/milaboard-egress.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now milaboard-egress
```

If you change `MILABOARD_HTTP_PORT`, change the port in `milaboard-input.nft` too.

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
Each archive has a unique name. Set `MILABOARD_BACKUP_DIR` to store archives
elsewhere. The script refuses a path inside `./data`.

The archives hold user data and uploads. Copy them to separate, protected
storage outside `./data`.

## Restore

Restore replaces the database and the uploads:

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

See [upgrading.md](upgrading.md). It lists the order of the schema scripts and
the Docker wrappers. After an upgrade, run `docker compose up -d --build`.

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
