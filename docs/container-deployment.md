# Container deployment

The Compose setup builds the app and stores its SQLite database and uploaded
files under `./data`. Back up both together. SQLite uses WAL mode, so a raw
copy while the app is running can miss committed data. The backup command
stops the app before it archives the full data directory, then starts it again.

## Start

Install Docker Compose v2. Set `MILABOARD_PUBLIC_ORIGIN` in `.env` to the
public HTTPS origin. Keep registration disabled unless you are creating the
first account. For example:

```dotenv
MILABOARD_PUBLIC_ORIGIN=https://milaboard.example.com
MILABOARD_ALLOW_REGISTRATION=false
```

Create the data directory and allow the container's `bun` user (UID 1000) to
write to it. Then build and start the service:

```sh
mkdir -p data/files
sudo chown -R 1000:1000 data
docker compose up -d --build
```

The service listens on port 4000 inside the container. Compose binds it to
`127.0.0.1:4000` by default. Set `MILABOARD_HTTP_PORT` in `.env` to change the
host port. A reverse proxy on the same host can connect to this loopback
address. If the reverse proxy runs on another host or in another container
network, set `MILABOARD_HTTP_BIND_ADDRESS` to an address that the proxy can
reach, such as the server's private network address. Keep firewall rules
limited to the proxy. Do not publish the Bun port directly to the public
internet.

## Network rules

Compose puts the app on a bridge named `milaboard0`. Docker publishes the port
through the forward path, so the host input rules do not cover it.
`deploy/milaboard-egress.nft` adds two restrictions: the container cannot start
new outbound connections, and only the reverse proxy and the host can connect
to it. This includes DNS, so features that need outbound access, such as email
and sign-in with Google or Apple, do not work until a reviewed exception is
added. Install the rules with `deploy/milaboard-egress.service`:

```sh
sudo mkdir -p /etc/milaboard
sudo cp deploy/milaboard-egress.nft deploy/milaboard-input.nft /etc/milaboard/
sudo cp deploy/milaboard-egress.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now milaboard-egress
```

Update the addresses in both `.nft` files to match your proxy and host.

## Backup

Run this command from the repository directory:

```sh
scripts/container-backup.sh
```

Backup and restore use the same exclusive maintenance lock, so they cannot
run at the same time. The backup command records the app's initial state and
container ID, stops any existing stable app container, then records its stopped
lifecycle metadata. It checks the container ID, stopped state, and lifecycle
metadata before and after it archives the database and upload directory. It
then writes a private compressed archive under `backups/`. It restores the
app's initial running or stopped state after success or failure. An absent app
must remain absent. The command stops on multiple or transitional app
containers.
Each archive uses a unique name and does not overwrite an earlier backup. You
can set `MILABOARD_BACKUP_DIR` to store backups elsewhere. Copy backups to
separate, protected storage outside `./data`. The script rejects backup paths
inside `./data`, including paths that reach it through a symlink. These archives
contain user data and uploaded files.

The maintenance lock coordinates these backup, restore, password-reset, and
schema-upgrade scripts. It does not prevent direct Docker Compose commands.
Do not run `docker compose start`, `stop`, `up`, or `down` while one of these
maintenance scripts is active. A direct concurrent command can change the app
state during the backup's checks.

## Restore

Restore replaces the current database and uploads. The script checks archive
paths, SQLite integrity, foreign keys, and the upload directory before it stops
the app. When the database has an `attachments` table, it also checks each
attachment blob against its database owner, blob key, size, and SHA-256. Older
databases with no attachment table remain valid restore sources. It does not
require one schema version because archives from older application versions can
be valid restore sources. Use an application version that supports the
archive's schema, and complete the applicable schema upgrades before starting
a newer version.
It fails if a backup or restore holds the maintenance lock. If a script stops
unexpectedly and leaves `.milaboard-maintenance.lock`, confirm that no backup
or restore is active before removing the empty lock directory.
Run as root so the restored files have the container's UID 1000, or run as UID
1000:

```sh
sudo scripts/container-restore.sh backups/milaboard-YYYYMMDDTHHMMSSZ-XXXXXX.tar.gz
```

The script starts the app and waits for a successful HTTP response. If startup
or the health check fails, it restores the previous data and tries to restart
the app with a recreated container. Recreating the container makes its bind
mount point at the new data directory. It uses the shared maintenance lock and a
unique private workspace under `data.restore.*`. It keeps the previous data
there after a successful restore, and keeps staging or failed restore data
there after a failure. It checks the app health after rollback. If the app does
not return healthy, it keeps the maintenance lock. Correct the app configuration
and confirm `/api/health` before you remove that lock. Remove a workspace only
after you confirm no restore is active and the data is not needed. If no data
directory existed before a failed restore, the app stays stopped and the lock
remains until you choose data to restore.

Use an archive made by the same or compatible application version. Database
schema upgrades are separate operations. Follow the applicable upgrade guide
before restoring data for a newer application version.

## Schema upgrades

Schema upgrades use dedicated wrappers. For task-assignment notifications,
run the wrapper from the repository directory:

```sh
scripts/container-upgrade-task-assignment-notifications.sh
```

It creates and validates a backup before changing the database, runs the
schema check and migration while the app is stopped, recreates the app, and
checks `/api/health`. On migration or health failure, it leaves the app stopped
and keeps the maintenance lock. Follow the recovery steps in the
[task-assignment notification upgrade guide](task-assignment-notifications.md#schema-upgrade).

Board templates require schema 31. The upgrade adds `boards_v2.is_template`
with a default of zero, so existing boards remain regular boards. The
standalone migration accepts schema 30 and validates database integrity before
and after its transaction:

```sh
bun scripts/upgrade-board-templates.ts /absolute/path/to/milaboard.sqlite
bun scripts/upgrade-board-templates.ts --apply /absolute/path/to/milaboard.sqlite
```

Run the read-only check first, with the service stopped. For Compose, use the
wrapper from the repository directory:

```sh
scripts/container-upgrade-board-templates.sh
```

The wrapper builds the app, stops it, creates and validates a backup, runs the
read-only check and migration in one-off containers, recreates the app, and
checks `/api/health`. If migration or health checks fail, it leaves the app
stopped and keeps the maintenance lock. Check `PRAGMA user_version` and the
app logs. Start only code that supports the current schema, or restore the
verified backup. Keep the lock until recovery is complete.

Schema 33 adds the per-Board published feedback setting. Use
[`scripts/container-upgrade-published-feedback.sh`](../scripts/container-upgrade-published-feedback.sh)
from the repository directory. The setting does not enable Preview write
controls in this build. See the
[`published feedback setting guide`](published-feedback-setting.md) for its
API and scope.

## Verification

The Compose service has been checked in an isolated project with a temporary
copy of the build context and temporary data. It bound to loopback on host port
41876, and the app health check returned HTTP 200. The check created a SQLite
fixture row and an uploaded file, made and validated a backup, changed both
fixtures, and restored the backup. After Compose recreated the app container,
the SQLite row and uploaded file had their original values. The check did not
use live deployment data.

Separate isolated checks exercised failed-health rollback, a pre-existing
workspace path, an occupied maintenance lock, and workspace setup failure.
These checks cover the scripts and their recovery paths.

The archive validator was also checked with temporary database and file
fixtures. It accepted a valid attachment and a legacy database with no
`attachments` table. It rejected a missing blob, same-size changed bytes, a
wrong-size blob, and an `attachments` table without the required columns. A
restore attempt with a missing blob failed before it called Docker. The
original data marker remained unchanged.

A separate temporary project used the application database initializer and
attachment upload service to create a database row and upload a 34-byte file.
The backup script created an archive successfully. After the temporary source
file was changed, the restore script restored the original uploaded bytes.
This check used a Docker command stub for Compose and health checks. It did not
check a real container start or the application health endpoint.

A real-container check used the pre-existing
`milaboardrestorecheck-app:latest` image (`sha256:513d4bd420428ffb18a0692b0431d2ddd51d8bb6d9db16d46bd6f39bfb52add3`,
created 2026-11-07). This image was not built from the current workspace
source. The current workspace copies of `container-backup.sh`,
`container-restore.sh`, and `container-archive.py` ran on the host. The check
used an isolated Compose project, temporary data, and loopback port 43876. The
app returned HTTP 200 from `/api/health`. Registration created a SQLite user
row. The app upload endpoint returned HTTP 201 for a 39-byte file. The
database attachment row recorded the file size and SHA-256
`3c6004ff96e8d0a7b7a2d310f229fc5d38dcd9e435568fb4254aeb96b0e24435`.
After backup, the user email and uploaded file bytes were changed. Restore
recreated the app container, restored the original email and blob, and the
app again returned HTTP 200 from `/api/health`. The restored blob hash matched
the original upload. The check used no live deployment data and did not build
an image because only 602 MB was free on the Docker filesystem.

An earlier current-source image build used a separate Docker daemon and
containerd with VFS storage under `/tmp`. Its Vite production build was killed
with exit 137, and the cgroup recorded an OOM kill. A later check used
overlay2 on `/tmp` instead. It started separate Docker and containerd processes
with private data, exec, state, socket, and PID paths. The existing Docker
daemon and its `/var/lib/docker` data were not used or changed.

The separate daemon reported the `overlay2` storage driver and passed a trivial
image build. The current workspace source then built as
`milaboard-current-source:check` from the repository Dockerfile. The build used
`docker build --network host` because the isolated daemon had its default bridge
disabled. Dependency installation and the Vite production build completed.
The image ID was
`sha256:f04ddd12bb7c1c3331b776f2c69ee7d7803e9c4ad7ef0566259684e0d386b782`.
At the start of the build, the host reported 5.2 GiB available memory. The
Docker data root was on the `/tmp` tmpfs, so the low free space on the root
filesystem did not limit the build.

The image ran in a temporary Compose project with temporary data. The isolated
daemon had `bridge=none`, so the app used host networking and bound only to
`127.0.0.1:4000`. That port was free before the check. The health endpoint
returned HTTP 200 with the configured `Host` header. The check added a SQLite
marker row and a synthetic file in the `files` directory, created and
validated a backup, changed both values, and restored the archive. The restored
row was `before backup`; the restored file bytes were
`original upload bytes\n`, with SHA-256
`96c9689d667d32fdddc7fed0f30300a28b2eb5d21a287ddf2a1719037f846d44`. Compose
recreated the app, and the health endpoint again returned HTTP 200. The check
used only temporary data. It did not change the repository backup or restore
scripts, call the upload API, or check attachment integrity. It did not run
tests.

A further real-container check built the current workspace Dockerfile source
with a separate Docker daemon and containerd, both stored under a unique
`/tmp` directory. The daemon used `overlay2` and host networking for the build.
The image ID was
`sha256:f6f76416a860eb44cef739e52e7ea6a47d937e6576e06fc433bd764da796b0ce`.
The app ran with isolated temporary data on loopback port 4000. This port was
free before the check. Port 4000 was used because the restore script health
check calls the app on that port. The existing Docker daemon continued to use
`/var/lib/docker`; it was not used for the build or app.

The current-source app returned HTTP 200 from `/api/health`. Registration and
file upload each returned HTTP 201 for a synthetic account and a 64-byte text
file. A board item claimed the upload. The database recorded its attachment
reference, size, and SHA-256
`3fdb25cd680bd4956eb897c039c36f523c4cb56c208e74b397a417aacf8adce2`. An
authenticated API download returned HTTP 200 and the original bytes. The current
backup script created an archive. After backup, the check changed the account
email and replaced the blob bytes. The current restore script restored the
archive and recreated the app container. The app returned HTTP 200 after
restore. SQLite `integrity_check` returned `ok`, and `foreign_key_check` returned
no rows. The account email, claimed attachment reference, and original blob
bytes were restored. The blob hash matched the database hash and the original
API download. The app, image, temporary archive, data, daemons, and private
network namespace were removed after the check. The check used no deployment
data and did not run tests.

### Schema-31 container replacement and restore — 2026-11-08

The current Dockerfile built and ran in an isolated Compose project with a new
bind-mounted data directory. The production-mode app returned a successful
health response. Its database reported schema 31 and passed `integrity_check`.
A synthetic account uploaded an 85-byte text file. A file card referenced the
upload, and an authenticated download returned the original bytes. The
attachment row and stored blob had the same SHA-256.

The active-backup command ran while the app was running:

```sh
MILABOARD_BACKUP_DIR=./backups bash scripts/container-backup.sh
```

The script stopped the app while it archived the database and files, validated
the archive, then restarted the app. Login and file download passed after the
backup. A forced container replacement used the existing bind mount; the
container ID changed from `4cf4cf610edf` to `16f4ac6a2379`. The app returned
healthy with schema 31, and the account, file card, and original 85 file bytes
remained available.

The archive was restored with `scripts/container-restore.sh` into a second
isolated Compose project with a clean data directory. The restore recreated
that app and returned a successful health response. Login, board read, and file
download passed. The restored database reported schema 31, `integrity_check`
returned `ok`, and `foreign_key_check` returned no rows. The restored
attachment row size and SHA-256 matched the stored blob and downloaded bytes.
Both projects, their data, the archive, and the temporary image were removed.
The check used no production data or deployment.

The current script checks that the same app container stays stopped after
archive creation and validation, before it publishes the archive. The exclusive
maintenance lock coordinates the project scripts, but direct Docker Compose
commands do not use that lock. Do not run them during backup or restore. The
script can detect state changes at its checks, but the lock cannot prevent an
external command from racing between checks.

For a standalone backup, lifecycle comparison starts after the script's own
intentional stop. It checks that `StartedAt`, `FinishedAt`, and `RestartCount`
stay unchanged during archive creation and validation. The final intentional
restart or stop is checked by container identity and state, without comparing
against the stopped lifecycle snapshot.

Locked backups used by the schema-upgrade wrappers also record the maintenance
lock owner, app container ID, and app lifecycle fields (`StartedAt`,
`FinishedAt`, and `RestartCount`). The script checks these values before
archiving and after archive validation. An absent app must remain absent. A
stable stopped or never-started `created` container is accepted. These checks
reject an observed lock replacement, container replacement, start and stop,
or restart before archive publication. They do not prevent a direct Compose
command from racing the checks. Do not run direct Compose commands during
maintenance.

### Backup state and restore check (2026-11-08)

A further isolated Compose run used a current-source image and a synthetic
schema-31 database with an account, board, file card, and 64-byte text upload.
The Compose service used `restart: unless-stopped`. A backup that began with
the app running returned it to running. A backup that began with the app
manually stopped left it exited. Both runs created validated archives.

A temporary service override made the app exit while its restart policy was
active. The backup completed while the container was reported as exited, and
the post-run state check confirmed it remained exited. This check did not
measure Docker's automatic restart timing.

The archive was restored into a separate Compose project with clean storage.
The restored app returned a successful health response. The database reported
schema 31, `integrity_check` returned `ok`, and `foreign_key_check` returned no
rows. The synthetic account, board, file card, and attachment row were present.
The restored 64-byte file hash matched its attachment row:
`dcf4d57c5acdb8a80b6aec27bb7c7e4fcaa4511eec45b605ee9ab1eb61b3bfa3`.
Both Compose projects, temporary data, archives, and the test image were
removed. This run did not test concurrent writes during archive creation.

The locked-mode checks were also exercised with a temporary Docker CLI stub
and synthetic schema-31 SQLite data. Stable exited, created, and absent app
states produced validated archives. A simulated start and stop changed the
same container's lifecycle fields and failed without publishing an archive.
Container replacement, lock-owner replacement, and a persistent app appearing
after an absent-state check also failed without publishing. Standalone stub
checks confirmed that an initially running app returned to running and an
initially exited app remained exited. A simulated start and stop during the
normal backup also failed without publishing.

An isolated Compose project created, but did not start, a container using a
local app image. The actual Docker runtime reported `created` before and after
`docker compose stop`. Locked backup created an archive and left that same
container in `created`. These checks do not prevent an external Docker command
from racing the final checks and archive publication.

At the time of this earlier check, a running-container rerun of the lifecycle
checks was not complete. The cached app image required schema 29 and could not
open the schema-31 fixture. A later current-source image run completed the
running backup and restore checks described below.

### Current running-container backup and restore check (2026-11-08)

A current-source image was built from the workspace and run in an isolated
Compose project with a temporary HTTPS proxy. The app used a fresh synthetic
account, a File card, and an 84-byte text upload. The normal backup completed
while the app was running. The same app container ID remained in use, and the
app returned to `running` after the script's intentional stop and restart.

After backup, the app received a synthetic Note, and the stored upload bytes
were changed. Restore recreated the app container and returned a successful
health response. The File card remained, the post-backup Note was absent, and
the download returned the original 84-byte upload. SQLite reported schema 31,
`integrity_check` returned `ok`, and `foreign_key_check` returned no rows.
The archive and fixture data came from the temporary project. The check did
not test concurrent writes during archive creation or automatic Docker restart
timing during a backup.

### Same-container lifecycle change during archive (2026-11-08)

An isolated Compose app used a fresh schema-31 database and a synthetic upload
file. A temporary `tar` wrapper paused archive creation after the backup script
stopped the app. The same container was started and stopped while the wrapper
waited. Its ID stayed the same, and its lifecycle timestamps changed. The
backup exited with `The app container lifecycle changed during backup.` and
published no archive. The script returned the app to its initial running
state.

A following ordinary backup completed. The same app container ID returned to
`running`, and the validated archive contained both the database and upload
file. The wrapper and Compose project were temporary. This check confirms the
script detects a same-container start and stop when the lifecycle change
occurs during archive creation. It does not prevent an external Docker command
from racing between lifecycle checks.

### Schema-32 backup, container replacement, and restore (2026-11-09)

The current workspace backup and restore scripts ran with the
`milaboard-palette-check:local` image
(`sha256:618cbe6ebdda5dc55e9ff69d1e59f52e3ec19cfb7b750a94061273662b3f1413`)
in an isolated Compose project under `/tmp/mila-schema32-docker-verify`. The
project used temporary bind-mounted data, registration enabled for a synthetic
account, and loopback port 43922. The database reported schema 32. It held one
uploaded 32-byte file whose database SHA-256 was
`1ddb076f99ce91df4f4a5ef13aea6df7e7e2f56227e28e3c9db1aa9e99ca13c6`.

The exact backup command was:

```sh
MILABOARD_BACKUP_DIR=./backups bash scripts/container-backup.sh
```

It created
`backups/milaboard-20261109T122858Z-L39t9R.tar.gz` (17,354 bytes), stopped
and restarted the app, and kept container ID
`a224e2f6a8cc71a5dc794b9745f0e5c2e58e944b9561cf634e30cbc60f647f73`.
After backup, the synthetic account email and stored file bytes were changed.
`docker compose up -d --force-recreate app` replaced the container. Its new ID
was `2bc85b0590b5acf378714765149cfe324ace0e4b679650f2ffbfcc41f6e3dcc1`.

The archive was restored with:

```sh
bash scripts/container-restore.sh backups/milaboard-20261109T122858Z-L39t9R.tar.gz
```

Restore created a new container with ID
`5c9b1219918f8fff6189facd6678a8e344ad6cc80a16082b01f82809d05871d2`. The
health endpoint returned HTTP 200. The database was schema 32, SQLite
`integrity_check` returned `ok`, and `foreign_key_check` returned no rows. The
account email returned to `fixture@example.invalid`. The upload row and 32-byte
blob returned, and the blob SHA-256 matched the stored database value and the
pre-backup upload. The successful restore retained the replaced data under
`data.restore.9vPmyDyN/previous` until cleanup. This check used no live data
and did not run tests.

### Protocol-41 operation backup, replacement, and restore (2026-11-09)

The current workspace image `milaboard-proto41-check:local`
(`sha256:bb1a3ded88be8165d1e5d0ba5d85b66df34d03a612e2e2566deff8937ebede5`)
ran in a private Docker daemon and an isolated Compose project under
`/tmp/mila-proto41-check.LI5soS`. The API reported board-operation protocol
41. The database reported schema 32. A synthetic owner shared a source Board
with a synthetic recipient. The recipient copied one plain To-do into Home
with an `item.create` and `todos.cloneShared` operation. The operation
returned HTTP 200.

The backup ran while the app was up. The app container was then replaced, and
the archive was restored. The restored app health check returned HTTP 200.
SQLite `integrity_check` returned `ok`; `foreign_key_check` returned no rows.
The copy remained present exactly once. This run did not upload a file and
did not include or verify file bytes. The schema-32 check above separately
verifies restoration of an uploaded file and its hash.

After restore, the source grant was revoked. Replaying the exact saved
protocol-41 mutation returned HTTP 200 and did not create a second copy. A
fresh copy mutation after revocation returned HTTP 403. This confirms the
saved operation result survives backup and restore, exact retry remains
idempotent after access revocation, and a new copy still requires current
source access. The check used synthetic accounts and isolated storage. No
live service or data was used.

### Schema-32 to schema-33 upgrade and schema-33 backup and restore (2026-11-09)

The published-feedback upgrade was checked with the current image in a private
Docker daemon and a temporary Compose project under `/tmp/mila-schema33-private`.
The daemon used its own Docker data root and containerd state. It had no bridge,
so the temporary Compose service used host networking. No live daemon or data
was used.

The disposable schema-32 fixture came from the current schema-33 app. It held a
synthetic owner, a Board, an active public link, and one uploaded 60-byte file.
With the app stopped, the feedback column was removed and `user_version` was
set to 32. SQLite reported `integrity_check=ok`, and the current
`upgrade-published-feedback.ts` dry-run reported that schema 32 and its
integrity checks passed. The exact
`container-upgrade-published-feedback.sh` wrapper then made its locked backup,
applied the migration, recreated the app, and reported it healthy. The
migration set the new feedback column to its default value of `1`, as expected.

For schema-33 preservation, the feedback value was then set to `0` through the
owner API while the public link was active. A schema-33 archive was created
with `container-backup.sh`. The app was replaced, and the live feedback value
and uploaded bytes were changed. `container-restore.sh` restored the archive
and the app returned HTTP 200. After restore, the database reported
`user_version=33`, `integrity_check=ok`, feedback value `0`, and the same active
public-link row. The uploaded file was 60 bytes. Its database SHA-256 and the
restored file SHA-256 both matched the pre-backup value. The archive included
the SQLite database and the file-storage directory. The file was an unclaimed
upload, so this check verifies file-storage backup and restore, not a file card
or attachment reference.

This check covers one valid schema-32 database and one schema-33 archive. It
does not cover other schema histories, damaged archives, or concurrent external
Docker lifecycle changes. It did not run tests.

## Operator account password reset

Use this procedure to reset an account password in a Docker Compose deployment.
Run the command below from the directory that contains `compose.yaml`, in a
protected interactive terminal. The reset command reads both password entries
without echoing them.

```sh
sudo scripts/container-reset-password.sh --email account@example.com
```

The wrapper first creates a protected backup with the container backup
procedure. This archive is a point-in-time copy from before the reset. The
wrapper then takes the same exclusive maintenance lock used by backup and
restore, stops the app, and runs the reset command in a one-off container.
Compose detects the interactive terminal and keeps standard input open for the
password prompts. The wrapper starts the app after success, command failure, or
a catchable signal. It releases the maintenance lock only after the app starts.
If restart fails, it keeps the lock. A forced kill or power loss can also leave
the lock in place. Start the app and remove that lock directory only after you
confirm no maintenance operation is active.

Enter the new password twice at the prompts. Do not put a password in a
command, environment variable, or service file.

The reset checks the current database schema. It changes the password hash,
deletes that account's sessions, and clears its security lock in one
transaction. The account must sign in again on all devices.

### Current-source PDF preview restore check (2026-11-10)

The current workspace Dockerfile built as image
`milaboard-pdf-restore:current` in a private Docker daemon and containerd under
`/tmp`. The existing Docker daemon and its data root were not used. The app
used an isolated bind-mounted data directory and loopback port 43871.

A synthetic account created `PDF Restore Check`, uploaded a 602-byte text-only
PDF, and added it to the Board. The authenticated Owner Preview PDF route
returned HTTP 200 with `application/pdf`. Its bytes matched the uploaded file
with SHA-256
`52de2e5cc4b2f8844bf3b7b4a27edff8450509d62c5d0596278d0cfcb20350f6`.
The built app also served its `PdfCanvasPreview` JavaScript chunk and
`pdf.worker.min` module with HTTP 200. This check confirmed asset availability,
not an in-browser canvas render.

With the app stopped, a manual `tar` command archived the SQLite database and
upload files. This run did not use the repository backup or restore scripts.
The database passed `integrity_check`; `foreign_key_check` returned no rows.
The check then changed the synthetic account name and replaced the PDF bytes.
It removed and recreated the app container, restored the archive into the
bind-mounted data directory, and created another app container from the same
image. After restore, the account name was `PDF`, the schema version was 33,
and the database checks passed. The Owner Preview route again returned HTTP
200. The restored PDF size and SHA-256 matched the attachment row and original
upload. The viewer chunk and PDF worker also returned HTTP 200 after restore.

The private daemon, containerd, image, containers, archive, account, database,
and uploaded file used temporary paths and were removed after the check. No
tests or deployment data were used.

### Schema-34 Trash purge receipt check (2026-11-10)

Schema 34 adds an account-bound receipt for explicit Trash purge requests that
include an intent ID. The receipt is stored in the same SQLite transaction as
the purge. It has no Board foreign key, so a receipt remains after a purged
Board is removed. The schema-33 migration was checked with a disposable
schema-33 database. Its dry run passed, and `upgrade-trash-purge-intents.ts
--apply` upgraded it to schema 34. The schema-34 validator and SQLite integrity
check passed.

The isolated API check used a temporary database, file directory, and two
synthetic accounts. An exact retry returned the saved purge result with
`replayed: true`. Reuse of the same intent with a changed fingerprint or a
different Trash scope returned HTTP 409. The same intent UUID under a second
account created a separate receipt. A legacy request with only `fingerprint`
still returned the prior response shape without receipt fields.

A SQLite online backup of that API database was placed in the repository
archive format and checked with `container-archive.py`. The restored database
passed `integrity_check` and schema-34 validation and retained both receipts.
After starting the app on the restored database, an authenticated exact retry
returned HTTP 200 and `replayed: true` with the saved result.

The SQLite check above did not run the full Compose wrappers. A later isolated
container check covers them below. The client does not yet persist or send
intent IDs, so the UI does not use this receipt recovery path.

### Schema-33 upgrade and schema-34 receipt backup and restore (2026-11-10)

The current source built as image `milaboard-schema34-check:current`
(`sha256:b4212afb38f1c93b061ad5df88058043f31d6a28361790656f60918d39a661cb`)
with a private Docker daemon and containerd under `/tmp/mila-schema34-compose`.
The daemon used `overlay2`, had no bridge, and built with host networking. The
Compose service used host networking and loopback access. The default Docker
daemon and its data root were not used.

The disposable app first created a schema-34 database. A synthetic owner
registered and uploaded an 88-byte file to Home. With the app stopped, the
receipt table was removed and the database version was set to 33. SQLite
reported `integrity_check=ok`. The locked
`container-upgrade-trash-purge-intents.sh` wrapper created a schema-33 backup,
ran the migration dry run and apply, recreated the app, and returned a healthy
response. The migrated database reported schema 34 and passed integrity checks.
The upload row and its file bytes remained present, and the file SHA-256
matched the attachment record.

An authenticated purge request created a receipt with intent
`15c31b10-f37a-41ce-8dd2-3bfe3015ee8a`. Its exact retry returned HTTP 200 with
`replayed: true`. The repository `container-backup.sh` then created
`milaboard-20261110T111711Z-k7HDiO.tar.gz` (15,520 bytes). The archive
SHA-256 was
`18e97cb42f530f06a4e3003d5ce3e39b8d24a0665361f88833479d0635886c71`. It
contained schema 34, the receipt, and the uploaded file. The file size was 88
bytes, with SHA-256
`8ee4184af05f6202142af0bbabf61d0553c8a5d4e87ba411a9c958ee0f302b6c`, matching
the attachment record. The saved purge result had `purgedCount: 0`.

After backup, the receipt was deleted, the account name was changed, and the
stored file bytes were replaced. The repository `container-restore.sh` restored
the archive, recreated the app, and returned a healthy response. The restored
database reported schema 34, `integrity_check=ok`, and no foreign-key errors.
The account name, receipt, and uploaded bytes matched the pre-backup values.
The exact purge request then returned HTTP 200 with the saved result and
`replayed: true`.

This check used temporary accounts, data, upload files, containers, image,
archive, and private daemon state. It did not use live data and did not run
tests. The wrapper test covers one schema-33 database and one schema-34 backup.
